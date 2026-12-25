//! The KittyCode desktop application: a thin Tauri layer over the workspace crates.

mod commands;
mod env;
mod error;
mod menu;
mod state;

use std::time::Instant;

use kittycode_presence::{Presence, Timing};
use tauri::{Manager, WindowEvent};

use commands::{extensions, git, presence, protocol, search, storage, terminal, window, workspace};
use state::{AppState, lock};

/// Folders given on the command line, for `kittycode path/to/project`.
fn folders_from_arguments() -> Vec<String> {
    std::env::args_os()
        .skip(1)
        .filter_map(|argument| dunce::canonicalize(argument).ok())
        .filter(|path| path.is_dir())
        .map(|path| path.to_string_lossy().into_owned())
        .collect()
}

pub fn run() {
    let started = Instant::now();
    let result = tauri::Builder::default()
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
                .initial_folders = folders_from_arguments();
            app.manage(state);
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
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("KittyCode could not start: {error}");
        std::process::exit(1);
    }
}
