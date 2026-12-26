//! These run a Unix shell; `windows.rs` covers Windows.
#![cfg(unix)]

use std::sync::mpsc::{self, Receiver};
use std::time::{Duration, Instant};

use kittycode_terminal::{SpawnOptions, TerminalEvent, TerminalManager};

fn spawn(manager: &TerminalManager, options: SpawnOptions) -> (u64, Receiver<TerminalEvent>) {
    let (sender, receiver) = mpsc::channel();
    let id = manager
        .spawn(options, move |_, event| {
            let _ = sender.send(event);
        })
        .unwrap();
    (id, receiver)
}

/// Collects output until `needle` shows up, the process exits, or the timeout passes.
fn read_until(receiver: &Receiver<TerminalEvent>, needle: &str) -> (String, Option<Option<u32>>) {
    let deadline = Instant::now() + Duration::from_secs(15);
    let mut output = String::new();
    while Instant::now() < deadline {
        match receiver.recv_timeout(Duration::from_millis(100)) {
            Ok(TerminalEvent::Output(bytes)) => {
                output.push_str(&String::from_utf8_lossy(&bytes));
                if !needle.is_empty() && output.contains(needle) {
                    return (output, None);
                }
            }
            Ok(TerminalEvent::Exit(code)) => return (output, Some(code)),
            Err(_) => {}
        }
    }
    (output, None)
}

fn options(command: Option<&str>) -> SpawnOptions {
    SpawnOptions {
        shell: Some("/bin/bash".into()),
        command: command.map(str::to_string),
        cwd: Some(std::env::temp_dir()),
        cols: 80,
        rows: 24,
        ..Default::default()
    }
}

#[test]
fn interactive_shell_accepts_input_and_resizes() {
    let manager = TerminalManager::default();
    let (id, receiver) = spawn(&manager, options(None));
    manager.resize(id, 101, 33).unwrap();
    manager
        .write(id, b"stty size; echo done-$((40+2))\n")
        .unwrap();
    let (output, _) = read_until(&receiver, "done-42");
    assert!(output.contains("done-42"), "{output:?}");
    assert!(output.contains("33 101"), "{output:?}");
    manager.kill(id);
    assert!(manager.write(id, b"x").is_err());
}

#[test]
fn tasks_report_exit_codes() {
    let manager = TerminalManager::default();
    let (_, receiver) = spawn(&manager, options(Some("echo hello; exit 3")));
    let (output, exit) = read_until(&receiver, "");
    assert!(output.contains("hello"), "{output:?}");
    assert_eq!(exit, Some(Some(3)));
}

/// The shape of the line the AI agents are started with, in the login shells of macOS and Linux.
#[test]
fn a_program_runs_through_each_login_shell() {
    for shell in ["/bin/bash", "/bin/zsh"] {
        if !std::path::Path::new(shell).exists() {
            continue;
        }
        let manager = TerminalManager::default();
        let line = r#"/usr/bin/env PATH='/nowhere':"$PATH" '/bin/echo' ready-$((40+2))"#;
        let mut options = options(Some(line));
        options.shell = Some(shell.into());
        let (_, receiver) = spawn(&manager, options);
        let (output, exit) = read_until(&receiver, "");
        assert!(output.contains("ready-42"), "{shell}: {output:?}");
        assert_eq!(exit, Some(Some(0)), "{shell}");
    }
}

#[test]
fn output_pauses_until_acknowledged() {
    let manager = TerminalManager::default();
    let (id, receiver) = spawn(
        &manager,
        options(Some("head -c 8000000 /dev/zero | tr '\\0' x")),
    );
    let mut received = 0;
    while let Ok(TerminalEvent::Output(bytes)) = receiver.recv_timeout(Duration::from_secs(2)) {
        received += bytes.len();
    }
    assert!(received < 2_000_000, "reader should pause, got {received}");
    let mut last_ack = received;
    manager.acknowledge(id, last_ack);
    while let TerminalEvent::Output(bytes) = receiver
        .recv_timeout(Duration::from_secs(5))
        .expect("output resumes")
    {
        last_ack = bytes.len();
        received += last_ack;
        manager.acknowledge(id, last_ack);
    }
    assert!(received >= 8_000_000, "got {received}");
}

#[test]
fn writing_does_not_wait_for_the_program_to_read() {
    let manager = TerminalManager::default();
    let (id, _receiver) = spawn(&manager, options(Some("sleep 30")));
    let started = Instant::now();
    for _ in 0..64 {
        manager.write(id, &b"unread line\n".repeat(4096)).unwrap();
    }
    assert!(started.elapsed() < Duration::from_secs(5));
    manager.kill(id);
}
