//! Language servers and debug adapters. Both are processes that speak a framed JSON protocol.

use kittycode_debugger::DetectedAdapter;
use kittycode_language_server::DetectedServer;
use kittycode_protocol::{Event, LaunchSpec};
use serde::Serialize;
use tauri::ipc::Channel;
use tauri::{State, Window};

use super::blocking;
use crate::error::{CommandError, CommandResult};
use crate::state::{AppState, lock};

#[derive(Clone, Serialize)]
#[serde(tag = "type", content = "data", rename_all = "lowercase")]
pub enum ProcessEvent {
    Message(String),
    Log(String),
    Closed(Option<i32>),
}

#[tauri::command]
pub async fn lsp_detect(state: State<'_, AppState>) -> CommandResult<Vec<DetectedServer>> {
    let path = state.path().to_string();
    blocking(move || Ok(kittycode_language_server::detect(&path))).await
}

#[tauri::command]
pub async fn dap_detect(state: State<'_, AppState>) -> CommandResult<Vec<DetectedAdapter>> {
    let path = state.path().to_string();
    blocking(move || Ok(kittycode_debugger::detect(&path))).await
}

/// Starts a language server or debug adapter. Both can execute code from the project (build
/// scripts, plugins, the debuggee itself), so this requires a trusted workspace.
#[tauri::command]
pub async fn process_start(
    window: Window,
    state: State<'_, AppState>,
    mut spec: LaunchSpec,
    on_event: Channel<ProcessEvent>,
) -> CommandResult<u64> {
    let label = window.label().to_string();
    if !state.is_window_trusted(&label) {
        return Err(CommandError::new(
            "untrusted",
            "trust this folder to run language servers and debuggers",
        ));
    }
    let mut env = state.env().clone();
    env.extend(spec.env.drain());
    spec.env = env;
    let connection = kittycode_protocol::launch(spec, move |event| {
        let event = match event {
            Event::Message(message) => ProcessEvent::Message(message),
            Event::Log(line) => ProcessEvent::Log(line),
            Event::Closed(code) => ProcessEvent::Closed(code),
        };
        let _ = on_event.send(event);
    })
    .await?;
    let id = state.next_id();
    lock(&state.windows)
        .entry(label)
        .or_default()
        .connections
        .insert(id, connection);
    Ok(id)
}

#[tauri::command]
pub fn process_send(
    window: Window,
    state: State<'_, AppState>,
    id: u64,
    message: String,
) -> CommandResult<()> {
    let windows = lock(&state.windows);
    let connection = windows
        .get(window.label())
        .and_then(|w| w.connections.get(&id))
        .ok_or_else(|| CommandError::new("closed", "the process is not running"))?;
    Ok(connection.send(message)?)
}

#[tauri::command]
pub fn process_stop(window: Window, state: State<'_, AppState>, id: u64) {
    if let Some(window) = lock(&state.windows).get_mut(window.label()) {
        window.connections.remove(&id);
    }
}
