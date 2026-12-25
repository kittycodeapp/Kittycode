use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use tokio::io::{AsyncBufRead, AsyncBufReadExt, AsyncWrite, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::process::{Child, Command};
use tokio::sync::{mpsc, oneshot};

use crate::framing::{read_message, write_message};

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Transport {
    #[default]
    Stdio,
    /// The adapter listens on a local port. `{port}` in the arguments is replaced by it.
    Tcp,
    /// Nothing is started: connect to a server that already listens on `port` of this
    /// machine, such as a program waiting for a debugger.
    Connect,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchSpec {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub cwd: Option<PathBuf>,
    #[serde(default)]
    pub env: HashMap<String, String>,
    #[serde(default)]
    pub transport: Transport,
    /// Only for [`Transport::Connect`]. The host is always the loopback address.
    #[serde(default)]
    pub port: Option<u16>,
}

#[derive(Debug)]
pub enum Event {
    Message(String),
    /// A line the process wrote to stderr, or to stdout when the protocol runs over TCP.
    Log(String),
    Closed(Option<i32>),
}

#[derive(Debug, thiserror::Error)]
pub enum ConnectionError {
    #[error("could not start '{command}': {reason}")]
    Spawn { command: String, reason: String },
    #[error("could not connect to the adapter: {0}")]
    Connect(String),
    #[error("the connection is closed")]
    Closed,
}

/// A running protocol server. Dropping it terminates the process.
#[derive(Debug)]
pub struct Connection {
    outgoing: mpsc::UnboundedSender<String>,
    _stop: oneshot::Sender<()>,
}

impl Connection {
    pub fn send(&self, message: String) -> Result<(), ConnectionError> {
        self.outgoing
            .send(message)
            .map_err(|_| ConnectionError::Closed)
    }
}

/// Keeps Windows from opening a console window for a background program.
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// On Windows a server is often the child of a script (npm installs `.cmd` files), and ending
/// the script alone would leave the server running.
#[cfg(windows)]
async fn kill_tree(child: &Child) {
    let Some(pid) = child.id() else { return };
    let _ = Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .await;
}

type Reader = Box<dyn AsyncBufRead + Unpin + Send>;
type Writer = Box<dyn AsyncWrite + Unpin + Send>;
type Sink = Arc<dyn Fn(Event) + Send + Sync>;

fn forward_lines(stream: impl tokio::io::AsyncRead + Unpin + Send + 'static, sink: Sink) {
    tokio::spawn(async move {
        let mut lines = BufReader::new(stream).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            sink(Event::Log(line));
        }
    });
}

async fn free_port() -> Result<u16, ConnectionError> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .await
        .map_err(|error| ConnectionError::Connect(error.to_string()))?;
    listener
        .local_addr()
        .map(|address| address.port())
        .map_err(|error| ConnectionError::Connect(error.to_string()))
}

async fn connect(port: u16) -> Result<TcpStream, ConnectionError> {
    let mut last = String::new();
    for _ in 0..100 {
        match TcpStream::connect(("127.0.0.1", port)).await {
            Ok(stream) => return Ok(stream),
            Err(error) => last = error.to_string(),
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    Err(ConnectionError::Connect(last))
}

fn write_queue(mut writer: Writer) -> mpsc::UnboundedSender<String> {
    let (outgoing, mut queue) = mpsc::unbounded_channel::<String>();
    tokio::spawn(async move {
        while let Some(message) = queue.recv().await {
            if write_message(&mut writer, &message).await.is_err() {
                break;
            }
        }
    });
    outgoing
}

/// A connection to a server that this program did not start and will not stop.
async fn attach(port: u16, sink: Sink) -> Result<Connection, ConnectionError> {
    let (read, write) = connect(port).await?.into_split();
    let outgoing = write_queue(Box::new(write));
    let (stop, stopped) = oneshot::channel::<()>();
    tokio::spawn(async move {
        let mut reader = BufReader::new(read);
        let messages = sink.clone();
        let pump = async move {
            while let Ok(Some(message)) = read_message(&mut reader).await {
                messages(Event::Message(message));
            }
        };
        tokio::select! {
            () = pump => {}
            _ = stopped => {}
        }
        sink(Event::Closed(None));
    });
    Ok(Connection {
        outgoing,
        _stop: stop,
    })
}

/// Starts the process described by `spec`. Must be called inside a Tokio runtime.
pub async fn launch(
    spec: LaunchSpec,
    on_event: impl Fn(Event) + Send + Sync + 'static,
) -> Result<Connection, ConnectionError> {
    let sink: Sink = Arc::new(on_event);
    let port = match spec.transport {
        Transport::Tcp => Some(free_port().await?),
        Transport::Stdio => None,
        Transport::Connect => {
            let port = spec
                .port
                .ok_or_else(|| ConnectionError::Connect("no port was given".into()))?;
            return attach(port, sink).await;
        }
    };
    let args: Vec<String> = match port {
        Some(port) => spec
            .args
            .iter()
            .map(|a| a.replace("{port}", &port.to_string()))
            .collect(),
        None => spec.args.clone(),
    };

    let mut command = Command::new(&spec.command);
    command
        .args(&args)
        .envs(&spec.env)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    if let Some(cwd) = &spec.cwd {
        command.current_dir(cwd);
    }
    let mut child: Child = command.spawn().map_err(|error| ConnectionError::Spawn {
        command: spec.command.clone(),
        reason: error.to_string(),
    })?;
    let (Some(stdin), Some(stdout), Some(stderr)) =
        (child.stdin.take(), child.stdout.take(), child.stderr.take())
    else {
        return Err(ConnectionError::Closed);
    };
    forward_lines(stderr, sink.clone());

    let (mut reader, writer): (Reader, Writer) = match port {
        Some(port) => {
            forward_lines(stdout, sink.clone());
            let (read, write) = connect(port).await?.into_split();
            (Box::new(BufReader::new(read)), Box::new(write))
        }
        None => (Box::new(BufReader::new(stdout)), Box::new(stdin)),
    };

    let outgoing = write_queue(writer);
    let (stop, stopped) = oneshot::channel::<()>();

    tokio::spawn(async move {
        let messages = sink.clone();
        let pump = tokio::spawn(async move {
            while let Ok(Some(message)) = read_message(&mut reader).await {
                messages(Event::Message(message));
            }
        });
        let code = tokio::select! {
            status = child.wait() => status.ok().and_then(|s| s.code()),
            // The connection was dropped: terminate the process.
            _ = stopped => {
                #[cfg(windows)]
                kill_tree(&child).await;
                let _ = child.start_kill();
                child.wait().await.ok().and_then(|s| s.code())
            }
        };
        // Deliver what is still buffered before reporting the exit.
        let _ = tokio::time::timeout(Duration::from_secs(1), pump).await;
        sink(Event::Closed(code));
    });

    Ok(Connection {
        outgoing,
        _stop: stop,
    })
}
