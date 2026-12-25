//! Tauri commands. Each module is a thin adapter from IPC to one of the workspace crates.

pub mod agents;
pub mod extensions;
pub mod git;
pub mod market;
pub mod presence;
pub mod protocol;
pub mod search;
pub mod storage;
pub mod terminal;
pub mod window;
pub mod workspace;

use crate::error::{CommandError, CommandResult};

/// Runs blocking work off the async runtime.
pub async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> CommandResult<T> + Send + 'static,
) -> CommandResult<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(CommandError::other)?
}
