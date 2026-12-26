//! The KittyCode desktop application: a thin Tauri layer over the workspace crates.

mod commands;
mod env;
mod error;
mod menu;
mod state;

use std::ffi::OsString;
use std::path::Path;
use std::time::Instant;

use kittycode_presence::{Presence, Timing};
use tauri::{AppHandle, Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;

use commands::{
    agents, extensions, git, market, presence, protocol, search, storage, terminal, window,
    workspace,
};
use state::{AppState, lock};

/// Folders given on the command line, for `kittycode path/to/project`.
fn folders(arguments: impl Iterator<Item = OsString>, directory: &Path) -> Vec<String> {
    arguments
        .filter_map(|argument| dunce::canonicalize(directory.join(argument)).ok())
        .filter(|path| path.is_dir())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

/// KittyCode was started again while it runs. Links need it to be one process, so this does what
/// the second process did: open a window.
fn launched_again(app: &AppHandle, arguments: Vec<String>, directory: String) {
    // The deep link plugin has had the link already, and it needs no new window.
    if arguments
        .iter()
        .skip(1)
        .any(|a| a.starts_with("kittycode:"))
    {
        return;
    }
    let mut wanted: Vec<Option<String>> = folders(
        arguments.into_iter().skip(1).map(OsString::from),
        Path::new(&directory),
    )
    .into_iter()
    .map(Some)
    .collect();
    if wanted.is_empty() {
        wanted.push(None);
    }
    let app = app.clone();
    // Creating a window from the event loop's own thread deadlocks on Windows.
    tauri::async_runtime::spawn(async move {
        for folder in wanted {
            if let Err(error) = window::open_window(&app, folder) {
                eprintln!("KittyCode could not open a window: {error}");
            }
        }
    });
}

pub fn run() {
    let started = Instant::now();
    let mut builder = tauri::Builder::default();
    // A test's isolated profile must not hand its launch to the KittyCode someone has open.
    if std::env::var_os("KITTYCODE_HOME").is_none()
        || std::env::var_os("KITTYCODE_SINGLE_INSTANCE").is_some()
    {
        // This has to be the first plugin.
        builder = builder.plugin(tauri_plugin_single_instance::init(launched_again));
    }
    let result = builder
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let paths = app.path();
            // KITTYCODE_HOME isolates the profile, which the end-to-end tests rely on.
            let (config_dir, data_dir) = match std::env::var_os("KITTYCODE_HOME") {
                Some(home) => {
                    let home = std::path::PathBuf::from(home);
                    (home.join("config"), home.join("data"))
                }
                None => (paths.app_config_dir()?, paths.app_data_dir()?),
            };
            let state = AppState::new(config_dir, &data_dir, started)?;
            lock(&state.windows)
                .entry("main".into())
                .or_default()
                .initial_folders = folders(std::env::args_os().skip(1), Path::new("."));
            app.manage(state);
            app.manage(market::Requests::default());
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    market::open_link(&handle, url.as_str());
                }
            });
            // The link that started the app arrived before anything listened.
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    market::open_link(app.handle(), url.as_str());
                }
            }
            // Installers register the link's scheme; an AppImage has none that would.
            #[cfg(target_os = "linux")]
            let register = app.env().appimage.is_some();
            #[cfg(not(target_os = "linux"))]
            let register = cfg!(windows) && !cfg!(debug_assertions);
            if register
                && std::env::var_os("KITTYCODE_HOME").is_none()
                && let Err(error) = app.deep_link().register_all()
            {
                eprintln!("KittyCode could not register its links: {error}");
            }
            let (discord, work) =
                Presence::new(kittycode_presence::candidates(), Timing::default());
            tauri::async_runtime::spawn(work);
            app.manage(presence::Shown::new(discord));
            // Ask the login shell now, in the background, so that the window does not wait.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                handle.state::<AppState>().env();
            });
            if cfg!(target_os = "macos") {
                let menu = menu::build(app.handle())?;
                app.set_menu(menu)?;
            }
            Ok(())
        })
        .on_menu_event(|app, event| menu::forward(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            if !matches!(event, WindowEvent::Destroyed) {
                return;
            }
            if let Some(state) = window.try_state::<AppState>() {
                state.close_window(window.label());
            }
            if let Some(shown) = window.try_state::<presence::Shown>() {
                shown.window_closed(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            window::app_init,
            window::app_ready,
            window::app_quit,
            window::app_restart,
            window::window_new,
            workspace::workspace_set,
            workspace::workspace_set_trust,
            workspace::workspace_info,
            workspace::fs_list_dir,
            workspace::fs_read,
            workspace::fs_write,
            workspace::fs_stamp,
            workspace::fs_create_file,
            workspace::fs_create_dir,
            workspace::fs_rename,
            workspace::fs_copy,
            workspace::fs_trash,
            workspace::fs_is_dir,
            search::search_text,
            search::search_cancel,
            search::search_replace,
            search::search_files,
            git::git_root,
            git::git_init,
            git::git_status,
            git::git_stage,
            git::git_unstage,
            git::git_discard,
            git::git_commit,
            git::git_show,
            git::git_log,
            git::git_commit_files,
            git::git_branches,
            git::git_checkout,
            git::git_create_branch,
            git::git_merge,
            git::git_abort_merge,
            git::git_fetch,
            git::git_pull,
            git::git_push,
            git::git_blame,
            terminal::terminal_spawn,
            terminal::terminal_write,
            terminal::terminal_resize,
            terminal::terminal_ack,
            terminal::terminal_kill,
            terminal::terminal_shells,
            agents::agents_detect,
            agents::agents_signed_in,
            protocol::lsp_detect,
            protocol::dap_detect,
            protocol::process_start,
            protocol::process_send,
            protocol::process_stop,
            storage::config_load,
            storage::config_save,
            storage::config_update,
            storage::config_path,
            storage::recent_list,
            storage::recent_remove,
            storage::kv_get,
            storage::kv_set,
            storage::history_list,
            storage::history_content,
            presence::presence_set,
            extensions::ext_list,
            extensions::ext_install,
            extensions::ext_uninstall,
            extensions::ext_set_enabled,
            extensions::ext_read_asset,
            extensions::ext_check_edit,
            extensions::ext_read_workspace,
            extensions::ext_write_workspace,
            market::market_requests,
            market::market_offer,
            market::market_install,
            market::market_list,
            market::market_readme,
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("KittyCode could not start: {error}");
        std::process::exit(1);
    }
}
