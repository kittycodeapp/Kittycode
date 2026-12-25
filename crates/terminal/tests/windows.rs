//! The terminal on Windows, with the shell it picks by itself (PowerShell).
#![cfg(windows)]

use std::sync::mpsc;
use std::time::{Duration, Instant};

use kittycode_terminal::{SpawnOptions, TerminalEvent, TerminalManager};

#[test]
fn a_command_reports_its_output_and_that_it_ended() {
    let manager = TerminalManager::default();
    let (sender, receiver) = mpsc::channel();
    let options = SpawnOptions {
        command: Some("Write-Output 'purr-42'; exit 3".into()),
        cwd: Some(std::env::temp_dir()),
        cols: 80,
        rows: 24,
        ..Default::default()
    };
    let id = manager
        .spawn(options, move |_, event| {
            let _ = sender.send(event);
        })
        .unwrap();

    let deadline = Instant::now() + Duration::from_secs(60);
    let mut output = String::new();
    let mut exit = None;
    let mut answered = false;
    while exit.is_none() && Instant::now() < deadline {
        match receiver.recv_timeout(Duration::from_millis(100)) {
            Ok(TerminalEvent::Output(bytes)) => {
                manager.acknowledge(id, bytes.len());
                output.push_str(&String::from_utf8_lossy(&bytes));
                // The console asks where the cursor is and waits for the answer, which the
                // terminal in the interface gives by itself.
                if !answered && output.contains("\x1b[6n") {
                    manager.write(id, b"\x1b[1;1R").unwrap();
                    answered = true;
                }
            }
            Ok(TerminalEvent::Exit(code)) => exit = Some(code),
            Err(_) => {}
        }
    }
    assert!(output.contains("purr-42"), "{output:?}");
    assert_eq!(exit, Some(Some(3)), "{output:?}");
}
