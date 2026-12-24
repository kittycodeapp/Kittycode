use std::path::PathBuf;

use purrsmith_fs::{DirEntry, TextFile, WorkspaceWatcher};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, Window};

use super::blocking;
use purrsmith_settings::ConfigFile;

use super::storage::config_changed;
use crate::error::{CommandError, CommandResult};
use crate::state::{AppState, lock};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceInfo {
    pub roots: Vec<String>,
    pub trusted: bool,
}

fn info(state: &AppState, window: &str) -> WorkspaceInfo {
    WorkspaceInfo {
        roots: state
            .roots(window)
            .iter()
            .map(|r| r.to_string_lossy().into_owned())
            .collect(),
        trusted: state.is_window_trusted(window),
    }
}

/// Makes `roots` the workspace of the calling window and starts watching them.
#[tauri::command]
pub async fn workspace_set(
    app: AppHandle,
    window: Window,
    roots: Vec<String>,
    on_change: Channel<Vec<String>>,
) -> CommandResult<WorkspaceInfo> {
    let label = window.label().to_string();
    blocking(move || {
        let state = app.state::<AppState>();
        let mut canonical = Vec::new();
        for root in &roots {
            let path = std::fs::canonicalize(root)
                .map_err(|e| CommandError::new("notFound", format!("{root}: {e}")))?;
            if !path.is_dir() {
                return Err(CommandError::new(
                    "invalid",
                    format!("{root} is not a folder"),
                ));
            }
            if !canonical.contains(&path) {
                state.db.add_recent(&path.to_string_lossy())?;
                canonical.push(path);
            }
        }

        let watcher = if canonical.is_empty() {
            None
        } else {
            let handle = app.clone();
            let owner = label.clone();
            Some(WorkspaceWatcher::new(&canonical, move |paths| {
                if let Some(window) = lock(&handle.state::<AppState>().windows).get_mut(&owner) {
                    window.files = None;
                }
                let paths = paths
                    .iter()
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                let _ = on_change.send(paths);
            })?)
        };

        {
            let mut windows = lock(&state.windows);
            let entry = windows.entry(label.clone()).or_default();
            entry.roots = canonical;
            entry.watcher = watcher;
            entry.files = None;
        }
        Ok(info(&state, &label))
    })
    .await
}

#[tauri::command]
pub async fn workspace_set_trust(
    app: AppHandle,
    window: Window,
    trusted: bool,
) -> CommandResult<WorkspaceInfo> {
    let label = window.label().to_string();
    blocking(move || {
        let state = app.state::<AppState>();
        for root in state.roots(&label) {
            state.db.set_trusted(&root, trusted)?;
        }
        if !trusted {
            // Stop everything that was allowed to run because of the trust.
            if let Some(window) = lock(&state.windows).get_mut(&label) {
                window.connections.clear();
            }
        }
        Ok(info(&state, &label))
    })
    .await
}

#[tauri::command]
pub async fn fs_list_dir(path: PathBuf) -> CommandResult<Vec<DirEntry>> {
    blocking(move || Ok(purrsmith_fs::list_dir(&path)?)).await
}

#[tauri::command]
pub async fn fs_read(path: PathBuf) -> CommandResult<TextFile> {
    blocking(move || Ok(purrsmith_fs::read_text(&path)?)).await
}

/// Saves a file. With `record_history`, the previous and the new contents go into the local
/// file history.
#[tauri::command]
pub async fn fs_write(
    app: AppHandle,
    path: PathBuf,
    content: String,
    bom: bool,
    expected_stamp: Option<String>,
    record_history: bool,
) -> CommandResult<String> {
    blocking(move || {
        let state = app.state::<AppState>();
        let previous = record_history
            .then(|| purrsmith_fs::read_text(&path).ok())
            .flatten()
            .map(|file| file.content);
        let stamp = purrsmith_fs::write_text(&path, &content, bom, expected_stamp.as_deref())?;
        let key = path.to_string_lossy();
        // History is a convenience: failing to record it must not fail the save.
        if let Some(previous) = previous {
            let _ = state.db.record_history(&key, &previous);
        }
        if record_history {
            let _ = state.db.record_history(&key, &content);
        }
        // Editing a configuration file by hand takes effect right away.
        for file in [ConfigFile::Settings, ConfigFile::Keybindings] {
            if path == state.config.path(file) {
                config_changed(&app, file);
            }
        }
        Ok(stamp)
    })
    .await
}

#[tauri::command]
pub async fn fs_stamp(path: PathBuf) -> CommandResult<Option<String>> {
    Ok(purrsmith_fs::stamp_of(&path).ok())
}

#[tauri::command]
pub async fn fs_create_file(path: PathBuf) -> CommandResult<()> {
    Ok(purrsmith_fs::create_file(&path)?)
}

#[tauri::command]
pub async fn fs_create_dir(path: PathBuf) -> CommandResult<()> {
    Ok(purrsmith_fs::create_dir(&path)?)
}

#[tauri::command]
pub async fn fs_rename(from: PathBuf, to: PathBuf) -> CommandResult<()> {
    blocking(move || Ok(purrsmith_fs::rename(&from, &to)?)).await
}

/// Copies `from` into `directory`, choosing a free name. Returns the new path.
#[tauri::command]
pub async fn fs_copy(from: PathBuf, directory: PathBuf) -> CommandResult<String> {
    blocking(move || {
        let name = from
            .file_name()
            .ok_or_else(|| CommandError::new("invalid", "nothing to copy"))?;
        let target = purrsmith_fs::unique_sibling(&directory.join(name));
        purrsmith_fs::copy(&from, &target)?;
        Ok(target.to_string_lossy().into_owned())
    })
    .await
}

#[tauri::command]
pub async fn fs_trash(path: PathBuf) -> CommandResult<()> {
    blocking(move || Ok(purrsmith_fs::trash_path(&path)?)).await
}

/// Lets the UI distinguish dropped folders from dropped files.
#[tauri::command]
pub async fn fs_is_dir(path: PathBuf) -> bool {
    path.is_dir()
}

#[tauri::command]
pub async fn workspace_info(
    window: Window,
    state: State<'_, AppState>,
) -> CommandResult<WorkspaceInfo> {
    Ok(info(&state, window.label()))
}
