use std::path::PathBuf;

use kittycode_extensions::{Installed, Listing, Permission};
use tauri::{Emitter, Manager, State, Window};

use crate::error::CommandResult;
use crate::state::{AppState, lock};

#[tauri::command]
pub async fn ext_list(state: State<'_, AppState>) -> CommandResult<Listing> {
    Ok(lock(&state.extensions).list())
}

/// Extensions run in every window: the others must follow what was done in this one.
pub(crate) fn tell_other_windows(window: &Window) {
    for label in window.app_handle().webview_windows().into_keys() {
        if label != window.label() {
            let _ = window.emit_to(label.as_str(), "extensions-changed", ());
        }
    }
}

#[tauri::command]
pub async fn ext_install(
    window: Window,
    state: State<'_, AppState>,
    source: PathBuf,
) -> CommandResult<Installed> {
    let installed = lock(&state.extensions).install(&source)?;
    tell_other_windows(&window);
    Ok(installed)
}

#[tauri::command]
pub async fn ext_uninstall(
    window: Window,
    state: State<'_, AppState>,
    id: String,
) -> CommandResult<()> {
    lock(&state.extensions).uninstall(&id)?;
    tell_other_windows(&window);
    Ok(())
}

#[tauri::command]
pub async fn ext_set_enabled(
    window: Window,
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> CommandResult<Installed> {
    let installed = lock(&state.extensions).set_enabled(&id, enabled)?;
    tell_other_windows(&window);
    Ok(installed)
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
    Ok(kittycode_fs::read_text(&path)?.content)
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
    if let Ok(previous) = kittycode_fs::read_text(&path) {
        let _ = state
            .db
            .record_history(&path.to_string_lossy(), &previous.content);
    }
    kittycode_fs::write_text(&path, &content, false, None)?;
    Ok(())
}
