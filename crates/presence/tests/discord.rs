//! The service against a stand-in for Discord's desktop app.

use std::path::PathBuf;
use std::time::{Duration, Instant};

use kittycode_presence::{
    Editing, FRAME, HANDSHAKE, OpenFile, PING, PONG, Presence, Timing, read_frame, write_frame,
};
use serde_json::{Value, json};
use tokio::time::timeout;

const APPLICATION: &str = "123456789012345678";
const TIMING: Timing = Timing {
    between_updates: Duration::from_millis(300),
    retry: Duration::from_millis(100),
};
const PATIENCE: Duration = Duration::from_secs(5);

/// Where the stand-in listens, unique to one test.
struct Address {
    path: PathBuf,
    _directory: tempfile::TempDir,
}

fn address() -> Address {
    let directory = tempfile::tempdir().unwrap();
    let path = if cfg!(windows) {
        let name = directory.path().file_name().unwrap().to_string_lossy();
        format!(r"\\.\pipe\kittycode-test-{name}").into()
    } else {
        directory.path().join("discord-ipc-0")
    };
    Address {
        path,
        _directory: directory,
    }
}

#[cfg(unix)]
mod discord {
    use std::path::Path;

    pub type Stream = tokio::net::UnixStream;
    pub struct Server(tokio::net::UnixListener);

    pub fn listen(path: &Path) -> Server {
        Server(tokio::net::UnixListener::bind(path).unwrap())
    }

    impl Server {
        pub async fn accept(self) -> Stream {
            self.0.accept().await.unwrap().0
        }
    }
}

#[cfg(windows)]
mod discord {
    use std::path::Path;

    use tokio::net::windows::named_pipe::{NamedPipeServer, ServerOptions};

    pub type Stream = NamedPipeServer;
    pub struct Server(NamedPipeServer);

    pub fn listen(path: &Path) -> Server {
        Server(ServerOptions::new().create(path).unwrap())
    }

    impl Server {
        pub async fn accept(self) -> Stream {
            self.0.connect().await.unwrap();
            self.0
        }
    }
}

async fn receive(stream: &mut discord::Stream) -> (u32, Value) {
    timeout(PATIENCE, read_frame(stream))
        .await
        .expect("nothing arrived")
        .expect("the connection ended")
}

/// Accepts the service and answers its handshake the way Discord does.
async fn greet(server: discord::Server) -> discord::Stream {
    let mut stream = timeout(PATIENCE, server.accept())
        .await
        .expect("no connection");
    let (opcode, hello) = receive(&mut stream).await;
    assert_eq!(opcode, HANDSHAKE);
    assert_eq!(hello, json!({ "v": 1, "client_id": APPLICATION }));
    let ready = json!({ "cmd": "DISPATCH", "evt": "READY" });
    write_frame(&mut stream, FRAME, &ready).await.unwrap();
    stream
}

fn editing(line: u32) -> Editing {
    Editing {
        folder: Some("cat-cafe".into()),
        file: Some(OpenFile {
            name: Some("main.rs".into()),
            language: "rust".into(),
            language_name: "Rust".into(),
            line,
            lines: 90,
        }),
        errors: Some(0),
        theme: "sakura".into(),
    }
}

#[tokio::test]
async fn shows_the_newest_state_without_flooding_discord_and_clears_it() {
    let address = address();
    let server = discord::listen(&address.path);
    let (presence, work) = Presence::new(vec![address.path.clone()], TIMING);
    let service = tokio::spawn(work);

    presence.show(APPLICATION, &editing(1));
    let mut stream = greet(server).await;
    let (opcode, first) = receive(&mut stream).await;
    let shown_at = Instant::now();
    assert_eq!(opcode, FRAME);
    assert_eq!(first["cmd"], "SET_ACTIVITY");
    assert_eq!(first["args"]["pid"], std::process::id());
    assert_eq!(
        first["args"]["activity"]["details"],
        "main.rs, line 1 of 90"
    );
    assert_eq!(first["args"]["activity"]["state"], "In cat-cafe, 0 errors");

    write_frame(&mut stream, PING, &json!({ "n": 1 }))
        .await
        .unwrap();
    assert_eq!(receive(&mut stream).await, (PONG, json!({ "n": 1 })));

    presence.show(APPLICATION, &editing(2));
    presence.show(APPLICATION, &editing(3));
    let (_, second) = receive(&mut stream).await;
    assert_eq!(
        second["args"]["activity"]["details"],
        "main.rs, line 3 of 90"
    );
    assert!(shown_at.elapsed() >= Duration::from_millis(250));

    presence.clear();
    let (_, cleared) = receive(&mut stream).await;
    assert_eq!(cleared["args"]["activity"], Value::Null);
    let after = timeout(PATIENCE, read_frame(&mut stream)).await.unwrap();
    assert!(after.is_err(), "the connection should be closed: {after:?}");

    drop(presence);
    timeout(PATIENCE, service).await.unwrap().unwrap();
}

#[tokio::test]
async fn connects_once_discord_is_started() {
    let address = address();
    let (presence, work) = Presence::new(vec![address.path.clone()], TIMING);
    tokio::spawn(work);

    presence.show(APPLICATION, &editing(7));
    tokio::time::sleep(TIMING.retry * 3).await;
    let mut stream = greet(discord::listen(&address.path)).await;
    let (_, shown) = receive(&mut stream).await;
    assert_eq!(
        shown["args"]["activity"]["details"],
        "main.rs, line 7 of 90"
    );
}

#[tokio::test]
async fn does_nothing_without_an_application_id() {
    let address = address();
    let server = discord::listen(&address.path);
    let (presence, work) = Presence::new(vec![address.path.clone()], TIMING);
    tokio::spawn(work);

    presence.show("", &editing(1));
    presence.show("not-a-number-at-all", &editing(2));
    let connection = timeout(TIMING.retry * 4, server.accept()).await;
    assert!(connection.is_err(), "it must not connect");
}
