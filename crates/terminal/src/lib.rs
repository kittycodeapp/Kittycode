//! Native pseudo terminals.
//!
//! Output is delivered with flow control: once [`HIGH_WATER`] bytes are unacknowledged the
//! reader pauses, so a program that floods the terminal cannot overwhelm the UI.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

use portable_pty::{ChildKiller, CommandBuilder, MasterPty, PtySize, native_pty_system};
use serde::{Deserialize, Serialize};

const HIGH_WATER: usize = 1024 * 1024;

#[derive(Debug, thiserror::Error)]
pub enum TerminalError {
    #[error("terminal error: {0}")]
    Pty(String),
    #[error("no terminal with id {0}")]
    Unknown(u64),
}

type Result<T> = std::result::Result<T, TerminalError>;

fn pty_error(error: impl std::fmt::Display) -> TerminalError {
    TerminalError::Pty(error.to_string())
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SpawnOptions {
    /// Shell to run; empty means the user's default login shell.
    pub shell: Option<String>,
    /// Command run through the shell instead of an interactive session (used by tasks).
    pub command: Option<String>,
    pub cwd: Option<PathBuf>,
    pub env: HashMap<String, String>,
    pub cols: u16,
    pub rows: u16,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ShellInfo {
    pub name: String,
    pub path: String,
}

pub enum TerminalEvent {
    Output(Vec<u8>),
    Exit(Option<u32>),
}

#[derive(Default)]
struct Flow {
    unacknowledged: Mutex<(usize, bool)>,
    changed: Condvar,
}

impl Flow {
    fn produced(&self, bytes: usize) {
        let Ok(mut state) = self.unacknowledged.lock() else {
            return;
        };
        state.0 += bytes;
        while state.0 > HIGH_WATER && !state.1 {
            state = match self.changed.wait(state) {
                Ok(state) => state,
                Err(_) => return,
            };
        }
    }

    fn consumed(&self, bytes: usize) {
        if let Ok(mut state) = self.unacknowledged.lock() {
            state.0 = state.0.saturating_sub(bytes);
            self.changed.notify_all();
        }
    }

    fn close(&self) {
        if let Ok(mut state) = self.unacknowledged.lock() {
            state.1 = true;
            self.changed.notify_all();
        }
    }
}

struct Session {
    /// Shared with the thread that waits for the program, which closes it on Windows.
    master: Master,
    input: Sender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    flow: Arc<Flow>,
}

type Master = Arc<Mutex<Option<Box<dyn MasterPty + Send>>>>;

/// How long the last output of an ended program gets to arrive before its Windows console is
/// closed.
const LAST_OUTPUT: Duration = Duration::from_millis(100);

impl Drop for Session {
    fn drop(&mut self) {
        self.flow.close();
        let _ = self.killer.kill();
    }
}

/// Input is written by a thread of its own: it keeps its order, and a program that does not
/// read it cannot block the caller. The thread ends when the session is dropped.
fn input_queue(mut writer: Box<dyn Write + Send>) -> Sender<Vec<u8>> {
    let (sender, receiver) = mpsc::channel::<Vec<u8>>();
    thread::spawn(move || {
        for data in receiver {
            if writer
                .write_all(&data)
                .and_then(|()| writer.flush())
                .is_err()
            {
                break;
            }
        }
    });
    sender
}

#[derive(Default)]
pub struct TerminalManager {
    sessions: Mutex<HashMap<u64, Session>>,
    next_id: AtomicU64,
}

/// The user's preferred shell, falling back to whatever exists.
pub fn default_shell(env: &HashMap<String, String>) -> String {
    if cfg!(windows) {
        let path = env
            .get("PATH")
            .cloned()
            .or_else(|| std::env::var("PATH").ok())
            .unwrap_or_default();
        return ["pwsh.exe", "powershell.exe"]
            .into_iter()
            .find_map(|name| find_in(&path, name))
            .unwrap_or_else(|| "cmd.exe".into());
    }
    env.get("SHELL")
        .cloned()
        .or_else(|| std::env::var("SHELL").ok())
        .filter(|shell| Path::new(shell).exists())
        .unwrap_or_else(|| {
            ["/bin/zsh", "/bin/bash", "/bin/sh"]
                .into_iter()
                .find(|shell| Path::new(shell).exists())
                .unwrap_or("sh")
                .to_string()
        })
}

fn find_in(path: &str, name: &str) -> Option<String> {
    std::env::split_paths(path)
        .map(|directory| directory.join(name))
        .find(|candidate| candidate.is_file())
        .map(|found| found.to_string_lossy().into_owned())
}

/// The shells a person can choose from.
pub fn available_shells() -> Vec<ShellInfo> {
    if cfg!(windows) {
        return windows_shells();
    }
    // Listed in `/etc/shells`, one entry per name.
    let listed = std::fs::read_to_string("/etc/shells").unwrap_or_default();
    let mut shells: Vec<ShellInfo> = Vec::new();
    for line in listed.lines().map(str::trim) {
        let path = Path::new(line);
        if line.starts_with('#') || !path.is_absolute() || !path.exists() {
            continue;
        }
        let Some(name) = path.file_name().map(|n| n.to_string_lossy().into_owned()) else {
            continue;
        };
        let interactive = !["nologin", "false", "git-shell", "rbash"].contains(&name.as_str());
        if interactive && !shells.iter().any(|shell| shell.name == name) {
            shells.push(ShellInfo {
                name,
                path: line.to_string(),
            });
        }
    }
    shells
}

fn windows_shells() -> Vec<ShellInfo> {
    let path = std::env::var("PATH").unwrap_or_default();
    let programs = std::env::var("ProgramFiles").unwrap_or_default();
    let git_bash = Path::new(&programs)
        .join("Git")
        .join("bin")
        .join("bash.exe");
    [
        ("PowerShell", find_in(&path, "pwsh.exe")),
        ("Windows PowerShell", find_in(&path, "powershell.exe")),
        ("Command Prompt", find_in(&path, "cmd.exe")),
        (
            "Git Bash",
            git_bash
                .is_file()
                .then(|| git_bash.to_string_lossy().into_owned()),
        ),
    ]
    .into_iter()
    .filter_map(|(name, path)| {
        Some(ShellInfo {
            name: name.into(),
            path: path?,
        })
    })
    .collect()
}

/// How a shell is started: interactively, or to run one command line.
fn shell_arguments(shell: &str, line: Option<&str>) -> Vec<String> {
    // Windows paths have to be taken apart by hand: this also runs in tests elsewhere.
    let file = shell.rsplit(['/', '\\']).next().unwrap_or(shell);
    let name = file.to_lowercase();
    let name = name.strip_suffix(".exe").unwrap_or(&name);
    let fixed: &[&str] = match (name, line.is_some()) {
        ("pwsh" | "powershell", false) => &["-NoLogo"],
        ("pwsh" | "powershell", true) => &["-NoLogo", "-Command"],
        ("cmd", false) => &[],
        ("cmd", true) => &["/d", "/s", "/c"],
        // A login shell so that PATH matches what the user sees in their own terminal.
        (_, false) => &["-l"],
        (_, true) => &["-l", "-c"],
    };
    fixed
        .iter()
        .map(ToString::to_string)
        .chain(line.map(str::to_string))
        .collect()
}

impl TerminalManager {
    /// Starts a shell. `on_event` is called from a background thread.
    pub fn spawn(
        &self,
        options: SpawnOptions,
        on_event: impl Fn(u64, TerminalEvent) + Send + 'static,
    ) -> Result<u64> {
        let size = PtySize {
            rows: options.rows.max(1),
            cols: options.cols.max(2),
            pixel_width: 0,
            pixel_height: 0,
        };
        let pair = native_pty_system().openpty(size).map_err(pty_error)?;

        let shell = options
            .shell
            .clone()
            .filter(|shell| !shell.is_empty())
            .unwrap_or_else(|| default_shell(&options.env));
        let mut command = CommandBuilder::new(&shell);
        command.args(shell_arguments(&shell, options.command.as_deref()));
        for (key, value) in &options.env {
            command.env(key, value);
        }
        command.env("TERM", "xterm-256color");
        command.env("COLORTERM", "truecolor");
        command.env("TERM_PROGRAM", "Purrsmith");
        if let Some(cwd) = options.cwd.as_ref().filter(|cwd| cwd.is_dir()) {
            command.cwd(cwd);
        }

        let mut child = pair.slave.spawn_command(command).map_err(pty_error)?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(pty_error)?;
        let writer = pair.master.take_writer().map_err(pty_error)?;
        let flow = Arc::new(Flow::default());
        let id = self.next_id.fetch_add(1, Ordering::Relaxed) + 1;

        let master: Master = Arc::new(Mutex::new(Some(pair.master)));
        let session = Session {
            master: master.clone(),
            input: input_queue(writer),
            killer: child.clone_killer(),
            flow: flow.clone(),
        };
        self.sessions.lock().map_err(pty_error)?.insert(id, session);

        let mut wait = move || child.wait().ok().map(|status| status.exit_code());
        // A Windows console keeps the output open after its program has ended, so the end of
        // the output cannot be waited for: the console has to be closed first.
        let wait: Box<dyn FnOnce() -> Option<u32> + Send> = if cfg!(windows) {
            let waiting = thread::spawn(move || {
                let code = wait();
                thread::sleep(LAST_OUTPUT);
                // Closed outside the lock: closing can block until the output is read.
                let console = master.lock().ok().and_then(|mut master| master.take());
                drop(console);
                code
            });
            Box::new(move || waiting.join().ok().flatten())
        } else {
            Box::new(wait)
        };

        thread::spawn(move || {
            let mut buffer = vec![0u8; 64 * 1024];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(count) => {
                        on_event(id, TerminalEvent::Output(buffer[..count].to_vec()));
                        flow.produced(count);
                    }
                }
            }
            on_event(id, TerminalEvent::Exit(wait()));
        });
        Ok(id)
    }

    /// Queues input for the program; returns without waiting for it to be read.
    pub fn write(&self, id: u64, data: &[u8]) -> Result<()> {
        let sessions = self.sessions.lock().map_err(pty_error)?;
        let session = sessions.get(&id).ok_or(TerminalError::Unknown(id))?;
        session
            .input
            .send(data.to_vec())
            .map_err(|_| pty_error("the terminal no longer takes input"))
    }

    pub fn resize(&self, id: u64, cols: u16, rows: u16) -> Result<()> {
        let sessions = self.sessions.lock().map_err(pty_error)?;
        let session = sessions.get(&id).ok_or(TerminalError::Unknown(id))?;
        let master = session.master.lock().map_err(pty_error)?;
        // Gone once the program has ended.
        let Some(master) = master.as_ref() else {
            return Ok(());
        };
        master
            .resize(PtySize {
                rows: rows.max(1),
                cols: cols.max(2),
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(pty_error)
    }

    /// Reports that the UI has processed `bytes` of output.
    pub fn acknowledge(&self, id: u64, bytes: usize) {
        if let Ok(sessions) = self.sessions.lock()
            && let Some(session) = sessions.get(&id)
        {
            session.flow.consumed(bytes);
        }
    }

    pub fn kill(&self, id: u64) {
        let session = self
            .sessions
            .lock()
            .ok()
            .and_then(|mut sessions| sessions.remove(&id));
        drop(session);
    }

    pub fn kill_all(&self) {
        if let Ok(mut sessions) = self.sessions.lock() {
            sessions.clear();
        }
    }
}

#[cfg(test)]
mod argument_tests {
    use super::shell_arguments;

    #[test]
    fn starts_each_kind_of_shell_its_own_way() {
        assert_eq!(shell_arguments("/bin/zsh", None), ["-l"]);
        assert_eq!(shell_arguments("/bin/bash", Some("ls")), ["-l", "-c", "ls"]);
        assert_eq!(
            shell_arguments(
                "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
                Some("npm.cmd test")
            ),
            ["-NoLogo", "-Command", "npm.cmd test"]
        );
        assert_eq!(shell_arguments("cmd.exe", None), Vec::<String>::new());
        assert_eq!(shell_arguments("C:/Git/bin/bash.exe", None), ["-l"]);
    }
}
