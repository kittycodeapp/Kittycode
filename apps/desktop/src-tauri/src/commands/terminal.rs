use purrsmith_terminal::{ShellInfo, SpawnOptions, TerminalEvent};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{State, Window};

use crate::error::CommandResult;
use crate::state::{AppState, lock};

/// Output arrives on the channel as raw bytes; the final message is `{"exit": code}`.
#[tauri::command]
pub async fn terminal_spawn(
    window: Window,
    state: State<'_, AppState>,
    mut options: SpawnOptions,
    on_event: Channel<InvokeResponseBody>,
) -> CommandResult<u64> {
    let mut env = state.env().clone();
    env.extend(options.env.drain());
    options.env = env;
    if options.cwd.is_none() {
        options.cwd = state.roots(window.label()).into_iter().next();
    }
    let id = state.terminals.spawn(options, move |_, event| {
        let body = match event {
            TerminalEvent::Output(bytes) => InvokeResponseBody::Raw(bytes),
            TerminalEvent::Exit(code) => {
                InvokeResponseBody::Json(serde_json::json!({ "exit": code }).to_string())
            }
        };
        let _ = on_event.send(body);
    })?;
    lock(&state.windows)
        .entry(window.label().to_string())
        .or_default()
        .terminals
        .push(id);
    Ok(id)
}

/// Not async: keystrokes must reach the terminal in the order they were typed.
#[tauri::command]
pub fn terminal_write(state: State<'_, AppState>, id: u64, data: String) -> CommandResult<()> {
    Ok(state.terminals.write(id, data.as_bytes())?)
}

#[tauri::command]
pub fn terminal_resize(
    state: State<'_, AppState>,
    id: u64,
    cols: u16,
    rows: u16,
) -> CommandResult<()> {
    Ok(state.terminals.resize(id, cols, rows)?)
}

#[tauri::command]
pub fn terminal_ack(state: State<'_, AppState>, id: u64, bytes: usize) {
    state.terminals.acknowledge(id, bytes);
}

#[tauri::command]
pub fn terminal_kill(state: State<'_, AppState>, id: u64) {
    state.terminals.kill(id);
}

#[tauri::command]
pub fn terminal_shells() -> Vec<ShellInfo> {
    purrsmith_terminal::available_shells()
}
