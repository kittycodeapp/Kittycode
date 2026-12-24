//! The environment used for child processes.
//!
//! Applications started from Finder or the Dock do not inherit the shell's `PATH`, so tools such
//! as language servers would not be found. On macOS we ask the login shell for its environment.

use std::collections::HashMap;
use std::io::Read;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const MARKER: &str = "__PURRSMITH_ENV__";

pub fn resolve() -> HashMap<String, String> {
    let mut env: HashMap<String, String> = std::env::vars_os()
        .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
        .collect();
    if cfg!(target_os = "macos")
        && let Some(shell_env) = from_login_shell(&env)
    {
        env.extend(shell_env);
    }
    env
}

fn from_login_shell(env: &HashMap<String, String>) -> Option<HashMap<String, String>> {
    let shell = env.get("SHELL").map_or("/bin/zsh", String::as_str);
    let script = format!("printf '%s' {MARKER}; /usr/bin/env -0");
    let mut child = Command::new(shell)
        .args(["-ilc", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let reader = std::thread::spawn(move || {
        let mut output = Vec::new();
        stdout.read_to_end(&mut output).map(|_| output)
    });
    // A shell configuration that waits for input must not stop the IDE from starting.
    let deadline = Instant::now() + Duration::from_secs(4);
    while child.try_wait().ok()?.is_none() {
        if Instant::now() > deadline {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(Duration::from_millis(20));
    }
    parse(&String::from_utf8_lossy(&reader.join().ok()?.ok()?))
}

fn parse(output: &str) -> Option<HashMap<String, String>> {
    let (_, variables) = output.split_once(MARKER)?;
    Some(
        variables
            .split('\0')
            .filter_map(|entry| entry.split_once('='))
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect(),
    )
}

#[cfg(test)]
mod tests {
    #[test]
    fn ignores_shell_noise_before_the_marker() {
        let env = super::parse("welcome!\n__PURRSMITH_ENV__PATH=/a:/b\0X=1=2\0").unwrap();
        assert_eq!(env["PATH"], "/a:/b");
        assert_eq!(env["X"], "1=2");
        assert!(super::parse("no marker").is_none());
    }
}
