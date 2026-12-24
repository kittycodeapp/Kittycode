use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use purrsmith_search::{FileHit, FileMatches, ReplaceSummary, SearchOptions, Summary};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, Window};

use super::blocking;
use crate::error::CommandResult;
use crate::state::{AppState, lock};

const MAX_INDEXED_FILES: usize = 200_000;

#[tauri::command]
pub async fn search_text(
    app: AppHandle,
    window: Window,
    id: u64,
    query: String,
    options: SearchOptions,
    on_file: Channel<FileMatches>,
) -> CommandResult<Summary> {
    let label = window.label().to_string();
    let state = app.state::<AppState>();
    let roots = state.roots(&label);
    let cancel = Arc::new(AtomicBool::new(false));
    if let Some(window) = lock(&state.windows).get_mut(&label) {
        // A new search supersedes the previous ones.
        for previous in window.searches.values() {
            previous.store(true, Ordering::Relaxed);
        }
        window.searches.clear();
        window.searches.insert(id, cancel.clone());
    }
    blocking(move || {
        Ok(purrsmith_search::search(
            &roots,
            &query,
            &options,
            &cancel,
            |file| {
                let _ = on_file.send(file);
            },
        )?)
    })
    .await
}

#[tauri::command]
pub fn search_cancel(window: Window, state: State<'_, AppState>, id: u64) {
    if let Some(window) = lock(&state.windows).get(window.label())
        && let Some(flag) = window.searches.get(&id)
    {
        flag.store(true, Ordering::Relaxed);
    }
}

#[tauri::command]
pub async fn search_replace(
    files: Vec<PathBuf>,
    query: String,
    options: SearchOptions,
    replacement: String,
) -> CommandResult<ReplaceSummary> {
    blocking(move || {
        Ok(purrsmith_search::replace_in_files(
            &files,
            &query,
            &options,
            &replacement,
        )?)
    })
    .await
}

/// Fuzzy file lookup for quick open.
#[tauri::command]
pub async fn search_files(
    app: AppHandle,
    window: Window,
    query: String,
    limit: usize,
) -> CommandResult<Vec<FileHit>> {
    let label = window.label().to_string();
    blocking(move || {
        let state = app.state::<AppState>();
        let cached = lock(&state.windows)
            .get(&label)
            .and_then(|w| w.files.clone());
        let files = match cached {
            Some(files) => files,
            None => {
                let roots = state.roots(&label);
                let files = Arc::new(purrsmith_search::list_files(&roots, MAX_INDEXED_FILES));
                if let Some(window) = lock(&state.windows).get_mut(&label) {
                    window.files = Some(files.clone());
                }
                files
            }
        };
        Ok(purrsmith_search::fuzzy_files(&files, &query, limit))
    })
    .await
}
