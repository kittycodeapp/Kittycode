//! Installing from the marketplace: the `kittycode://install/…` link and the download.
//!
//! A link only names an extension. What it is, what it may do and where it comes from is read
//! from the marketplace's index, shown to the user, and installed once they agree.

use std::sync::Mutex;
use std::time::Duration;

use kittycode_extensions::market::{self, Entry};
use kittycode_extensions::{Installed, Status};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State, Window};

use crate::commands::extensions::tell_other_windows;
use crate::error::{CommandError, CommandResult};
use crate::state::{AppState, lock};

/// The index and the packages are files of one release, which also counts the downloads.
const MARKET: &str = "https://github.com/kittycodeapp/Kittycode/releases/download/extensions/";

/// Extensions asked for by a link and not yet shown to the user.
#[derive(Default)]
pub struct Requests(Mutex<Vec<String>>);

pub fn open_link(app: &AppHandle, link: &str) {
    let Some(id) = market::requested_id(link) else {
        return;
    };
    {
        let requests = app.state::<Requests>();
        let mut waiting = lock(&requests.0);
        if !waiting.iter().any(|other| other == id) {
            waiting.push(id.to_string());
        }
    }
    // The window in front shows it. One that is still loading asks for it when it is ready.
    let windows = app.webview_windows();
    let front = windows
        .values()
        .find(|window| window.is_focused().unwrap_or(false))
        .or_else(|| windows.get("main"))
        .or_else(|| windows.values().next());
    if let Some(window) = front {
        let _ = window.unminimize();
        let _ = window.set_focus();
        let _ = app.emit_to(window.label(), "market-requested", ());
    }
}

/// Hands the waiting requests to the window that asks, once.
#[tauri::command]
pub fn market_requests(requests: State<'_, Requests>) -> Vec<String> {
    std::mem::take(&mut *lock(&requests.0))
}

/// Another marketplace, for tests. A release build only knows the real one.
fn override_url() -> Option<String> {
    std::env::var("KITTYCODE_MARKET_URL")
        .ok()
        .filter(|_| cfg!(debug_assertions))
}

async fn download(file: &str, limit: u64) -> CommandResult<Vec<u8>> {
    let unreachable = |error: reqwest::Error| {
        CommandError::other(format!("The marketplace cannot be reached: {error}"))
    };
    if rustls::crypto::CryptoProvider::get_default().is_none() {
        // The provider the updater uses as well; the default one would add a C library to the
        // build. Installing fails only if someone else was faster.
        #[allow(deprecated)]
        let _ = rustls::crypto::ring::default_provider().install_default();
    }
    let test = override_url();
    let client = reqwest::Client::builder()
        .user_agent(concat!("KittyCode/", env!("CARGO_PKG_VERSION")))
        .https_only(test.is_none())
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(unreachable)?;
    let url = format!("{}{file}", test.as_deref().unwrap_or(MARKET));
    let mut response = client
        .get(url)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(unreachable)?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(unreachable)? {
        if (bytes.len() + chunk.len()) as u64 > limit {
            return Err(CommandError::other(
                "The download is larger than it should be.",
            ));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn look_up(id: &str) -> CommandResult<Entry> {
    let index = download("index.json", market::MAX_INDEX_BYTES).await?;
    Ok(market::find(&String::from_utf8_lossy(&index), id)?)
}

#[derive(Serialize)]
pub struct Offer {
    entry: Entry,
    status: Status,
}

#[tauri::command]
pub async fn market_offer(state: State<'_, AppState>, id: String) -> CommandResult<Offer> {
    let entry = look_up(&id).await?;
    let status = lock(&state.extensions).status_of(&entry);
    Ok(Offer { entry, status })
}

/// Installs and enables what `market_offer` returned, after the user agreed to it. `sha256` is
/// that of the package they were shown.
#[tauri::command]
pub async fn market_install(
    window: Window,
    state: State<'_, AppState>,
    id: String,
    sha256: String,
) -> CommandResult<Installed> {
    let entry = look_up(&id).await?;
    if entry.sha256 != sha256 {
        return Err(CommandError::other(format!(
            "{} has just changed in the marketplace. Try again.",
            entry.display_name
        )));
    }
    let bytes = download(&entry.file, entry.size).await?;
    let installed = {
        let registry = lock(&state.extensions);
        registry.install_bundle(&bytes, &entry)?;
        registry.set_enabled(&entry.id, true)?
    };
    tell_other_windows(&window);
    Ok(installed)
}
