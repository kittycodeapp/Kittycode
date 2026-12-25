//! The environment used for child processes.
//!
//! Applications started from Finder or the Dock do not inherit the shell's `PATH`, so tools such
//! as language servers would not be found. On macOS we ask the login shell for its environment.

use std::collections::HashMap;
use std::io::Read;
use std::process::{Command, Stdio};
use std::sync::mpsc;
use std::time::Duration;

const MARKER: &str = "__KITTYCODE_ENV__";
const END: &str = "__KITTYCODE_END__";
/// A shell configuration that hangs or waits for input must not stop the IDE from working.
const PATIENCE: Duration = Duration::from_secs(4);

pub fn resolve() -> HashMap<String, String> {
    let mut env: HashMap<String, String> = std::env::vars_os()
        .filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?)))
        .collect();
    if cfg!(target_os = "macos") {
        // Started from a terminal, we already have the shell's environment, possibly one the
        // user prepared (an activated virtualenv) which must not be overwritten.
        if !env.contains_key("TERM") {
            let shell = env.get("SHELL").map_or("/bin/zsh", String::as_str);
            if let Some(shell_env) = from_login_shell(shell, PATIENCE) {
                env.extend(shell_env);
            }
        }
        with_utf8_locale(&mut env);
    }
    if cfg!(windows) {
        with_upper_path(&mut env);
    }
    env
}

/// Windows calls the variable `Path`. Its own lookups ignore case, a `HashMap` does not.
fn with_upper_path(env: &mut HashMap<String, String>) {
    let found = env
        .keys()
        .find(|key| key.eq_ignore_ascii_case("path"))
        .cloned();
    if let Some(value) = found.and_then(|key| env.remove(&key)) {
        env.insert("PATH".into(), value);
    }
}

/// Applications started by macOS have no locale, and programs in the terminal then mangle
/// everything that is not ASCII.
fn with_utf8_locale(env: &mut HashMap<String, String>) {
    if !["LANG", "LC_ALL", "LC_CTYPE"]
        .iter()
        .any(|key| env.get(*key).is_some_and(|value| !value.is_empty()))
    {
        env.insert("LANG".into(), "en_US.UTF-8".into());
    }
}

fn from_login_shell(shell: &str, patience: Duration) -> Option<HashMap<String, String>> {
    let script = format!("printf '%s' {MARKER}; /usr/bin/env -0; printf '%s' {END}");
    let mut child = Command::new(shell)
        .args(["-ilc", &script])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    let mut stdout = child.stdout.take()?;
    let (done, output) = mpsc::channel();
    // Reads up to the end marker, not to the end of the pipe: a program started by the shell
    // configuration (an agent, say) can keep the pipe open for as long as it runs.
    std::thread::spawn(move || {
        let mut output = Vec::new();
        let mut buffer = [0; 4096];
        while let Ok(read @ 1..) = stdout.read(&mut buffer) {
            output.extend_from_slice(&buffer[..read]);
            if String::from_utf8_lossy(&output).contains(END) {
                break;
            }
        }
        let _ = done.send(output);
    });
    let output = output.recv_timeout(patience);
    let _ = child.kill();
    let _ = child.wait();
    parse(&String::from_utf8_lossy(&output.ok()?))
}

fn parse(output: &str) -> Option<HashMap<String, String>> {
    let (_, rest) = output.split_once(MARKER)?;
    let (variables, _) = rest.split_once(END)?;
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
    #[cfg(unix)]
    use std::os::unix::fs::PermissionsExt;
    #[cfg(unix)]
    use std::time::Instant;

    use super::*;

    #[test]
    fn ignores_shell_noise_around_the_markers() {
        let env =
            parse("welcome!\n__KITTYCODE_ENV__PATH=/a:/b\0X=1=2\0__KITTYCODE_END__bye").unwrap();
        assert_eq!(env["PATH"], "/a:/b");
        assert_eq!(env["X"], "1=2");
        assert_eq!(env.len(), 2);
        assert!(parse("no marker").is_none());
        // Cut off before the end, the last value could be half a value.
        assert!(parse("__KITTYCODE_ENV__PATH=/a").is_none());
    }

    #[test]
    fn finds_the_windows_path_under_any_spelling() {
        let mut env = HashMap::from([("Path".to_string(), "C:\\x".to_string())]);
        with_upper_path(&mut env);
        assert_eq!(env.get("PATH").map(String::as_str), Some("C:\\x"));
        assert_eq!(env.len(), 1);
    }

    /// The tests that write a shell and then run it take turns. A process started by one while the
    /// other is still writing its script holds that script open, and it cannot be run ("Text file
    /// busy").
    #[cfg(unix)]
    static ONE_SCRIPT_AT_A_TIME: std::sync::Mutex<()> = std::sync::Mutex::new(());

    /// A shell whose configuration runs `setup` before the requested command.
    #[cfg(unix)]
    fn shell(directory: &std::path::Path, setup: &str) -> String {
        let path = directory.join("shell");
        std::fs::write(
            &path,
            format!("#!/bin/sh\n{setup}\nexec /bin/sh -c \"$2\"\n"),
        )
        .unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        path.to_string_lossy().into_owned()
    }

    #[cfg(unix)]
    #[test]
    fn reads_the_login_shell_even_when_it_leaves_a_program_running() {
        let _turn = ONE_SCRIPT_AT_A_TIME
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let directory = tempfile::tempdir().unwrap();
        // The background sleep keeps the output pipe open.
        let shell = shell(directory.path(), "sleep 20 &\nexport FROM_SHELL=yes");
        let started = Instant::now();
        let env = from_login_shell(&shell, Duration::from_secs(10)).unwrap();
        assert_eq!(env["FROM_SHELL"], "yes");
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[cfg(unix)]
    #[test]
    fn gives_up_on_a_shell_that_hangs() {
        let _turn = ONE_SCRIPT_AT_A_TIME
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        let directory = tempfile::tempdir().unwrap();
        let shell = shell(directory.path(), "sleep 20");
        let started = Instant::now();
        assert!(from_login_shell(&shell, Duration::from_millis(300)).is_none());
        assert!(started.elapsed() < Duration::from_secs(5));
    }

    #[test]
    fn sets_a_locale_only_when_there_is_none() {
        let mut env = HashMap::new();
        with_utf8_locale(&mut env);
        assert_eq!(env["LANG"], "en_US.UTF-8");
        let mut env = HashMap::from([("LC_ALL".to_string(), "de_CH.UTF-8".to_string())]);
        with_utf8_locale(&mut env);
        assert!(!env.contains_key("LANG"));
    }
}
