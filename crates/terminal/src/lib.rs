//! Native pseudo terminals.
//!
//! Output is delivered with flow control: once [`HIGH_WATER`] bytes are unacknowledged the
//! reader pauses, so a program that floods the terminal cannot overwhelm the UI.

use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Condvar, Mutex};
use std::thread;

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
    master: Box<dyn MasterPty + Send>,
    input: Sender<Vec<u8>>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    flow: Arc<Flow>,
}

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
    env.get("SHELL")
        .cloned()
        .or_else(|| std::env::var("SHELL").ok())
        .filter(|shell| std::path::Path::new(shell).exists())
        .unwrap_or_else(|| {
            ["/bin/zsh", "/bin/bash", "/bin/sh"]
                .into_iter()
                .find(|shell| std::path::Path::new(shell).exists())
                .unwrap_or("sh")
                .to_string()
        })
}

/// Shells listed in `/etc/shells`, one entry per name.
pub fn available_shells() -> Vec<ShellInfo> {
    let listed = std::fs::read_to_string("/etc/shells").unwrap_or_default();
    let mut shells: Vec<ShellInfo> = Vec::new();
    for line in listed.lines().map(str::trim) {
        let path = std::path::Path::new(line);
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
        match &options.command {
            // A login shell so that PATH matches what the user sees in their own terminal.
            Some(line) => command.args(["-l", "-c", line]),
            None => command.arg("-l"),
        }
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

        let session = Session {
            master: pair.master,
            input: input_queue(writer),
            killer: child.clone_killer(),
            flow: flow.clone(),
        };
        self.sessions.lock().map_err(pty_error)?.insert(id, session);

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
            let code = child.wait().ok().map(|status| status.exit_code());
            on_event(id, TerminalEvent::Exit(code));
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
        session
            .master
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
