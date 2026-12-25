//! Settings, keybindings and IDE state.

use kittycode_settings::{ConfigFile, HistoryEntry};
use serde_json::Value;
use tauri::{AppHandle, Emitter, State};

use crate::error::CommandResult;
use crate::state::AppState;

#[tauri::command]
pub async fn config_load(state: State<'_, AppState>, file: ConfigFile) -> CommandResult<Value> {
    Ok(state.config.load(file)?)
}

/// Every window has its own copy of the configuration, so all of them are told to reload it.
pub(crate) fn config_changed(app: &AppHandle, file: ConfigFile) {
    let _ = app.emit("config-changed", file);
}

#[tauri::command]
pub async fn config_save(
    app: AppHandle,
    state: State<'_, AppState>,
    file: ConfigFile,
    value: Value,
) -> CommandResult<()> {
    state.config.save(file, &value)?;
    config_changed(&app, file);
    Ok(())
}

/// Sets or (without a value) removes one setting and returns all settings as saved.
#[tauri::command]
pub async fn config_update(
    app: AppHandle,
    state: State<'_, AppState>,
    file: ConfigFile,
    key: String,
    value: Option<Value>,
) -> CommandResult<Value> {
    let saved = state.config.update(file, &key, value)?;
    config_changed(&app, file);
    Ok(saved)
}

/// Path of a configuration file, creating it if needed so that it can be opened in the editor.
#[tauri::command]
pub async fn config_path(state: State<'_, AppState>, file: ConfigFile) -> CommandResult<String> {
    let path = state.config.path(file);
    if !path.exists() {
        state.config.save(file, &state.config.load(file)?)?;
    }
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn recent_list(state: State<'_, AppState>) -> CommandResult<Vec<String>> {
    Ok(state.db.recent(15)?)
}

#[tauri::command]
pub async fn recent_remove(state: State<'_, AppState>, path: String) -> CommandResult<()> {
    Ok(state.db.remove_recent(&path)?)
}

#[tauri::command]
pub async fn kv_get(state: State<'_, AppState>, key: String) -> CommandResult<Option<String>> {
    Ok(state.db.get(&key)?)
}

#[tauri::command]
pub async fn kv_set(state: State<'_, AppState>, key: String, value: String) -> CommandResult<()> {
    Ok(state.db.set(&key, &value)?)
}

#[tauri::command]
pub async fn history_list(
    state: State<'_, AppState>,
    path: String,
) -> CommandResult<Vec<HistoryEntry>> {
    Ok(state.db.history(&path)?)
}

#[tauri::command]
pub async fn history_content(state: State<'_, AppState>, id: i64) -> CommandResult<Option<String>> {
    Ok(state.db.history_content(id)?)
}
