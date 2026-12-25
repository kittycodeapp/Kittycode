use serde::Serialize;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder, Window};

use crate::error::CommandResult;
use crate::state::{AppState, lock};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub version: &'static str,
    pub platform: &'static str,
    /// These three are for the About window.
    pub arch: &'static str,
    pub tauri: &'static str,
    pub webview: String,
    pub config_dir: String,
    pub initial_folders: Vec<String>,
    pub home: Option<String>,
}

/// Called once by every window when it loads.
#[tauri::command]
pub fn app_init(window: Window, state: State<'_, AppState>) -> AppInfo {
    let initial_folders = lock(&state.windows)
        .get_mut(window.label())
        .map(|w| std::mem::take(&mut w.initial_folders))
        .unwrap_or_default();
    AppInfo {
        version: env!("CARGO_PKG_VERSION"),
        platform: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        tauri: tauri::VERSION,
        webview: tauri::webview_version().unwrap_or_default(),
        config_dir: state.config.directory().to_string_lossy().into_owned(),
        initial_folders,
        home: std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .ok(),
    }
}

/// Milliseconds from process start until the UI reported it is usable.
#[tauri::command]
pub fn app_ready(state: State<'_, AppState>) -> u64 {
    let elapsed = state.started.elapsed().as_millis() as u64;
    if std::env::var_os("KITTYCODE_PERF").is_some() {
        println!("kittycode: ui ready after {elapsed} ms");
    }
    elapsed
}

#[tauri::command]
pub fn app_quit(app: AppHandle) {
    app.state::<AppState>().terminals.kill_all();
    app.exit(0);
}

/// Starts the application anew, after an update replaced it.
#[tauri::command]
pub fn app_restart(app: AppHandle) {
    app.state::<AppState>().terminals.kill_all();
    app.restart();
}

pub fn open_window(app: &AppHandle, folder: Option<String>) -> tauri::Result<()> {
    let state = app.state::<AppState>();
    let label = format!("win-{}", state.next_id());
    if let Some(folder) = folder {
        lock(&state.windows)
            .entry(label.clone())
            .or_default()
            .initial_folders = vec![folder];
    }
    let builder = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
        .title("KittyCode")
        .inner_size(1360.0, 860.0)
        .min_inner_size(760.0, 480.0);
    #[cfg(target_os = "macos")]
    let builder = builder
        .title_bar_style(tauri::TitleBarStyle::Overlay)
        .hidden_title(true);
    // Windows' own title bar cannot take the theme's colors, so the interface draws one.
    #[cfg(windows)]
    let builder = builder.decorations(false);
    builder.build()?;
    Ok(())
}

// Window creation must be async, otherwise it deadlocks on some platforms.
#[tauri::command]
pub async fn window_new(app: AppHandle, folder: Option<String>) -> CommandResult<()> {
    Ok(open_window(&app, folder)?)
}
