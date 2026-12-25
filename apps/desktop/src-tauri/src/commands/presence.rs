//! Discord presence: the window in front says what it shows.

use std::sync::Mutex;

use kittycode_presence::{Editing, Presence};
use tauri::{State, Window};

use crate::state::lock;

/// The presence service and the window whose activity it shows.
pub struct Shown {
    presence: Presence,
    window: Mutex<Option<String>>,
}

impl Shown {
    pub fn new(presence: Presence) -> Self {
        Self {
            presence,
            window: Mutex::default(),
        }
    }

    /// A closed window's file must not stay on the profile.
    pub fn window_closed(&self, label: &str) {
        let mut window = lock(&self.window);
        if window.as_deref() == Some(label) {
            self.presence.clear();
            *window = None;
        }
    }
}

/// `editing` is `None` when presence is switched off.
#[tauri::command]
pub fn presence_set(
    window: Window,
    shown: State<'_, Shown>,
    application_id: String,
    editing: Option<Editing>,
) {
    let Some(editing) = editing else {
        return shown.presence.clear();
    };
    *lock(&shown.window) = Some(window.label().to_owned());
    shown.presence.show(&application_id, &editing);
}
