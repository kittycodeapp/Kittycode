//! The command-line agents of the AI view. The list is fixed here: neither the web view nor an
//! extension can have this look for anything else.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::State;

use super::blocking;
use crate::error::CommandResult;
use crate::state::AppState;

/// Each agent and the names its program goes by.
const AGENTS: [(&str, &[&str]); 5] = [
    ("claude", &["claude"]),
    ("codex", &["codex"]),
    ("copilot", &["copilot"]),
    ("cursor", &["cursor-agent", "agent"]),
    ("antigravity", &["agy"]),
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Agents {
    /// Where each installed agent is, by its id. A missing one is not installed.
    programs: HashMap<&'static str, String>,
    /// The `PATH` they were found in, for the terminal they run in.
    path: String,
    home: String,
}

/// `fresh` reads the environment again, which an installer that just ran may have changed.
#[tauri::command]
pub async fn agents_detect(state: State<'_, AppState>, fresh: bool) -> CommandResult<Agents> {
    let known = state.env().clone();
    blocking(move || {
        let env = if fresh { crate::env::resolve() } else { known };
        let home = std::env::home_dir().unwrap_or_default();
        let path = search_path(&env, &home);
        Ok(Agents {
            programs: find(&path),
            path,
            home: home.to_string_lossy().into_owned(),
        })
    })
    .await
}

/// The `PATH` of the environment, and where the installers of the agents put their programs even
/// when a shell's configuration does not list it yet.
fn search_path(env: &HashMap<String, String>, home: &Path) -> String {
    let mut folders: Vec<PathBuf> =
        std::env::split_paths(env.get("PATH").map_or("", String::as_str)).collect();
    #[cfg(windows)]
    if let Some(path) = stored_path() {
        folders.extend(std::env::split_paths(&path));
    }
    folders.push(home.join(".local").join("bin"));
    #[cfg(windows)]
    if let Some(data) = env
        .iter()
        .find(|(key, _)| key.eq_ignore_ascii_case("appdata"))
    {
        folders.push(Path::new(data.1).join("npm"));
    }
    let mut seen = std::collections::HashSet::new();
    folders.retain(|folder| !folder.as_os_str().is_empty() && seen.insert(folder.clone()));
    std::env::join_paths(folders)
        .map(|joined| joined.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// The `PATH` as Windows has it stored now. A running application keeps the one it started with,
/// so a program installed since would not be found.
#[cfg(windows)]
fn stored_path() -> Option<String> {
    use std::os::windows::process::CommandExt;
    let script = "[Console]::OutputEncoding=[Text.Encoding]::UTF8;\
        [Environment]::GetEnvironmentVariable('Path','User') + ';' + \
        [Environment]::GetEnvironmentVariable('Path','Machine')";
    let output = std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", script])
        .creation_flags(0x0800_0000) // no console window
        .output()
        .ok()?;
    Some(String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn find(path: &str) -> HashMap<&'static str, String> {
    AGENTS
        .iter()
        .filter_map(|(id, names)| {
            let found = names.iter().find_map(|name| {
                let found = which::which_in(name, Some(path), Path::new("/")).ok()?;
                // Plenty of programs could be called `agent`; only Cursor's counts.
                (*name != "agent" || is_cursor(&found)).then_some(found)
            })?;
            Some((*id, found.to_string_lossy().into_owned()))
        })
        .collect()
}

fn is_cursor(program: &Path) -> bool {
    let real = std::fs::canonicalize(program).unwrap_or_else(|_| program.to_path_buf());
    real.to_string_lossy().to_lowercase().contains("cursor")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_nothing_in_an_empty_path() {
        assert!(find("/nonexistent").is_empty());
    }

    #[test]
    fn adds_the_installers_folder_once() {
        let home = Path::new("/home/cat");
        let env = HashMap::from([("PATH".to_string(), "/usr/bin".to_string())]);
        let path = search_path(&env, home);
        let folders: Vec<PathBuf> = std::env::split_paths(&path).collect();
        assert!(folders.contains(&PathBuf::from("/usr/bin")));
        assert_eq!(
            folders
                .iter()
                .filter(|folder| **folder == home.join(".local").join("bin"))
                .count(),
            1
        );
    }

    #[cfg(unix)]
    #[test]
    fn takes_a_program_called_agent_only_if_it_is_cursors() {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let program = |name: &str| {
            let path = directory.path().join(name);
            std::fs::create_dir_all(path.parent().unwrap()).unwrap();
            std::fs::write(&path, "#!/bin/sh\n").unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
            path
        };
        program("other/agent");
        program("claude");
        let real = program("cursor-agent-home/run");
        let cursor = directory.path().join("cursor-bin");
        std::fs::create_dir(&cursor).unwrap();
        std::os::unix::fs::symlink(real, cursor.join("agent")).unwrap();

        let path = |folders: &[&Path]| {
            std::env::join_paths(folders)
                .unwrap()
                .to_string_lossy()
                .into_owned()
        };
        let found = find(&path(&[&directory.path().join("other"), directory.path()]));
        assert!(found.contains_key("claude"));
        assert!(!found.contains_key("cursor"));
        assert!(find(&path(&[&cursor])).contains_key("cursor"));
    }
}
