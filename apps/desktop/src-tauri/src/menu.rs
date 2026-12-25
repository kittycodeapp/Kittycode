//! The macOS menu bar.
//!
//! Tauri's default menu claims Cmd+W, Cmd+H and others that the IDE handles itself. This menu
//! keeps the native clipboard items, which WebKit needs, and forwards the rest to the UI.

use tauri::menu::{Menu, MenuItemBuilder, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Wry};

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str, text: &str| MenuItemBuilder::with_id(id, text).build(app);
    let separator = || PredefinedMenuItem::separator(app);

    let application = Submenu::with_items(
        app,
        "KittyCode",
        true,
        &[
            &item("workbench.action.showAboutDialog", "About KittyCode")?,
            &separator()?,
            &item("workbench.action.openSettings", "Settings…")?,
            &item("kittycode.checkForUpdates", "Check for Updates…")?,
            &separator()?,
            &PredefinedMenuItem::services(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &separator()?,
            &MenuItemBuilder::with_id("workbench.action.quit", "Quit KittyCode")
                .accelerator("Cmd+Q")
                .build(app)?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &item("workbench.action.newWindow", "New Window")?,
            &item("workbench.action.files.openFolder", "Open Folder…")?,
            &item("workbench.action.files.openFile", "Open File…")?,
            &separator()?,
            &item("workbench.action.files.save", "Save")?,
            &item("workbench.action.files.saveAs", "Save As…")?,
            &item("workbench.action.files.saveAll", "Save All")?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &separator()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &item("workbench.action.showCommands", "Command Palette…")?,
            &separator()?,
            &item("workbench.view.explorer", "Explorer")?,
            &item("workbench.view.scm", "Source Control")?,
            &item("workbench.view.debug", "Run and Debug")?,
            &item("workbench.view.extensions", "Extensions")?,
            &item("workbench.actions.view.problems", "Problems")?,
            &separator()?,
            &item(
                "workbench.action.toggleSidebarVisibility",
                "Toggle Side Bar",
            )?,
            &item("workbench.action.togglePanel", "Toggle Panel")?,
        ],
    )?;
    let go = Submenu::with_items(
        app,
        "Go",
        true,
        &[
            &item("workbench.action.quickOpen", "Go to File…")?,
            &item("editor.action.gotoLine", "Go to Line…")?,
            &item("editor.action.revealDefinition", "Go to Definition")?,
        ],
    )?;
    let terminal = Submenu::with_items(
        app,
        "Terminal",
        true,
        &[
            &item("workbench.action.terminal.new", "New Terminal")?,
            &item("workbench.action.terminal.split", "Split Terminal")?,
            &item("workbench.action.terminal.kill", "Kill Terminal")?,
        ],
    )?;
    let run = Submenu::with_items(
        app,
        "Run",
        true,
        &[
            &item("workbench.action.debug.start", "Start Debugging")?,
            &item("workbench.action.debug.stop", "Stop Debugging")?,
            &separator()?,
            &item("workbench.action.tasks.runTask", "Run Task…")?,
            &item("workbench.action.tasks.build", "Run Build Task")?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    Menu::with_items(
        app,
        &[
            &application,
            &file,
            &edit,
            &view,
            &go,
            &run,
            &terminal,
            &window,
        ],
    )
}

/// Sends the chosen command to the focused window.
pub fn forward(app: &AppHandle, command: &str) {
    let windows = app.webview_windows();
    let target = windows
        .values()
        .find(|w| w.is_focused().unwrap_or(false))
        .or_else(|| windows.values().next());
    if let Some(window) = target {
        let _ = app.emit_to(window.label(), "menu-command", command);
    }
}
