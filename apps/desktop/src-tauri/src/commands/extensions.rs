use std::path::PathBuf;

use purrsmith_extensions::{Installed, Listing, Permission};
use tauri::{State, Window};

use crate::error::CommandResult;
use crate::state::{AppState, lock};

#[tauri::command]
pub async fn ext_list(state: State<'_, AppState>) -> CommandResult<Listing> {
    Ok(lock(&state.extensions).list())
}

#[tauri::command]
pub async fn ext_install(state: State<'_, AppState>, source: PathBuf) -> CommandResult<Installed> {
    Ok(lock(&state.extensions).install(&source)?)
}

#[tauri::command]
pub async fn ext_uninstall(state: State<'_, AppState>, id: String) -> CommandResult<()> {
    Ok(lock(&state.extensions).uninstall(&id)?)
}

#[tauri::command]
pub async fn ext_set_enabled(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> CommandResult<Installed> {
    Ok(lock(&state.extensions).set_enabled(&id, enabled)?)
}

#[tauri::command]
pub async fn ext_read_asset(
    state: State<'_, AppState>,
    id: String,
    path: String,
) -> CommandResult<String> {
    Ok(lock(&state.extensions).read_asset(&id, &path)?)
}

/// Whether an extension may change the text of this file in the editor.
#[tauri::command]
pub async fn ext_check_edit(
    window: Window,
    state: State<'_, AppState>,
    id: String,
    path: PathBuf,
) -> CommandResult<()> {
    let roots = state.roots(window.label());
    lock(&state.extensions).workspace_path(&id, Permission::EditorWrite, &roots, &path)?;
    Ok(())
}

/// File access on behalf of an extension. The registry checks its permission and confines the
/// path to the workspace.
#[tauri::command]
pub async fn ext_read_workspace(
    window: Window,
    state: State<'_, AppState>,
    id: String,
    path: PathBuf,
) -> CommandResult<String> {
    let roots = state.roots(window.label());
    let path =
        lock(&state.extensions).workspace_path(&id, Permission::WorkspaceRead, &roots, &path)?;
    Ok(purrsmith_fs::read_text(&path)?.content)
}

#[tauri::command]
pub async fn ext_write_workspace(
    window: Window,
    state: State<'_, AppState>,
    id: String,
    path: PathBuf,
    content: String,
) -> CommandResult<()> {
    let roots = state.roots(window.label());
    let path =
        lock(&state.extensions).workspace_path(&id, Permission::WorkspaceWrite, &roots, &path)?;
    if let Ok(previous) = purrsmith_fs::read_text(&path) {
        let _ = state
            .db
            .record_history(&path.to_string_lossy(), &previous.content);
    }
    purrsmith_fs::write_text(&path, &content, false, None)?;
    Ok(())
}
