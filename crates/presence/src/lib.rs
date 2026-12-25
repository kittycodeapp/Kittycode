//! Shows what is being edited in the user's Discord profile.
//!
//! Discord's desktop app listens on a local socket (Unix) or named pipe (Windows). This crate
//! talks to that and to nothing else; Discord itself puts the activity on the profile. Without a
//! running Discord nothing happens.

mod ipc;
mod service;

pub use ipc::{CLOSE, FRAME, HANDSHAKE, PING, PONG, candidates, read_frame, write_frame};
pub use service::{Presence, Timing, is_application_id};

use serde::Deserialize;
use serde_json::{Value, json};

/// Where the language logos live, one directory per theme.
const IMAGES: &str = "https://kittycode.dev/discord";
const WEBSITE: &str = "https://kittycode.dev";
const FALLBACK_THEME: &str = "glass-pink";

/// What the editor shows. It carries the names of the folder and the file, never a path.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Editing {
    /// Name of the open folder; `None` keeps it out of the profile.
    pub folder: Option<String>,
    /// The file in front, or `None` when no file is open.
    pub file: Option<OpenFile>,
    /// How many errors the editor knows of; `None` keeps the number out of the profile.
    pub errors: Option<u32>,
    pub theme: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenFile {
    /// The name without the path; `None` keeps it out of the profile, or there is none yet.
    pub name: Option<String>,
    /// Identifier such as `rust`, which also names the logo.
    pub language: String,
    pub language_name: String,
    pub line: u32,
    pub lines: u32,
}

/// Ids go into image addresses, so anything but a plain identifier is replaced.
fn identifier<'a>(value: &'a str, fallback: &'a str) -> &'a str {
    let plain = !value.is_empty()
        && value.len() <= 32
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if plain { value } else { fallback }
}

/// Cuts a long name short, so that what follows it stays readable.
fn shortened(name: &str) -> String {
    const LIMIT: usize = 80;
    if name.chars().count() <= LIMIT {
        return name.to_owned();
    }
    name.chars().take(LIMIT - 1).chain(['…']).collect()
}

/// Discord accepts between 2 and 128 characters in its text fields.
fn text(value: &str) -> String {
    let mut text: String = value.chars().take(128).collect();
    while text.chars().count() < 2 {
        text.push(' ');
    }
    text
}

/// The activity in the form Discord's `SET_ACTIVITY` command takes.
pub fn activity(editing: &Editing, started: u64) -> Value {
    let theme = identifier(&editing.theme, FALLBACK_THEME);
    let logo = |name: &str| format!("{IMAGES}/{theme}/{name}.png");
    let (details, assets) = match &editing.file {
        Some(file) => (
            {
                let line = format!("{} of {}", file.line, file.lines.max(file.line));
                match file.name.as_deref().filter(|name| !name.is_empty()) {
                    Some(name) => format!("{}, line {line}", shortened(name)),
                    None => format!("Line {line}"),
                }
            },
            json!({
                "large_image": logo(identifier(&file.language, "plaintext")),
                "large_text": text(&file.language_name),
                "small_image": logo("kittycode"),
                "small_text": "KittyCode",
            }),
        ),
        None => (
            "No file open".to_owned(),
            json!({ "large_image": logo("kittycode"), "large_text": "KittyCode" }),
        ),
    };
    let mut activity = json!({
        "details": text(&details),
        "assets": assets,
        "timestamps": { "start": started },
        "buttons": [{ "label": "Download now", "url": WEBSITE }],
        "instance": false,
    });
    let folder = editing
        .folder
        .as_deref()
        .filter(|name| !name.is_empty())
        .map(|name| format!("In {}", shortened(name)));
    let errors = editing
        .errors
        .filter(|_| editing.file.is_some())
        .map(|count| match count {
            1 => "1 error".to_owned(),
            _ => format!("{count} errors"),
        });
    let state: Vec<String> = folder.into_iter().chain(errors).collect();
    if !state.is_empty() {
        activity["state"] = text(&state.join(", ")).into();
    }
    activity
}

#[cfg(test)]
mod tests {
    use super::*;

    fn editing() -> Editing {
        Editing {
            folder: Some("cat-cafe".into()),
            file: Some(OpenFile {
                name: Some("main.rs".into()),
                language: "rust".into(),
                language_name: "Rust".into(),
                line: 42,
                lines: 310,
            }),
            errors: Some(2),
            theme: "midnight".into(),
        }
    }

    #[test]
    fn describes_the_file_the_folder_the_errors_and_the_language_in_the_theme() {
        let activity = activity(&editing(), 7);
        assert_eq!(activity["details"], "main.rs, line 42 of 310");
        assert_eq!(activity["state"], "In cat-cafe, 2 errors");
        assert_eq!(
            activity["assets"]["large_image"],
            "https://kittycode.dev/discord/midnight/rust.png"
        );
        assert_eq!(activity["assets"]["large_text"], "Rust");
        assert_eq!(
            activity["assets"]["small_image"],
            "https://kittycode.dev/discord/midnight/kittycode.png"
        );
        assert_eq!(activity["buttons"][0]["label"], "Download now");
        assert_eq!(activity["buttons"][0]["url"], "https://kittycode.dev");
        assert_eq!(activity["timestamps"]["start"], 7);
    }

    #[test]
    fn leaves_out_a_hidden_folder_and_copes_without_a_file() {
        let activity = activity(
            &Editing {
                folder: None,
                file: None,
                ..editing()
            },
            0,
        );
        assert!(activity.get("state").is_none());
        assert_eq!(activity["details"], "No file open");
        assert!(activity["assets"].get("small_image").is_none());
    }

    #[test]
    fn counts_errors_in_words_and_leaves_out_what_is_hidden() {
        let mut shown = editing();
        shown.folder = None;
        shown.errors = Some(1);
        shown.file.as_mut().unwrap().name = None;
        let one = activity(&shown, 0);
        assert_eq!(one["details"], "Line 42 of 310");
        assert_eq!(one["state"], "1 error");

        shown.errors = Some(0);
        assert_eq!(activity(&shown, 0)["state"], "0 errors");

        shown.errors = None;
        assert!(activity(&shown, 0).get("state").is_none());
    }

    #[test]
    fn keeps_strange_ids_out_of_addresses_and_long_names_within_limits() {
        let mut strange = editing();
        strange.theme = "../../x".into();
        strange.folder = Some("ä".repeat(300));
        strange.file.as_mut().unwrap().language = "a b?c".into();
        strange.file.as_mut().unwrap().name = Some("ü".repeat(300));
        let activity = activity(&strange, 0);
        assert_eq!(
            activity["assets"]["large_image"],
            "https://kittycode.dev/discord/glass-pink/plaintext.png"
        );
        // Both names are cut, and the line and the errors survive.
        let details = activity["details"].as_str().unwrap();
        assert!(details.ends_with("…, line 42 of 310"), "{details}");
        let state = activity["state"].as_str().unwrap();
        assert!(state.ends_with("…, 2 errors"), "{state}");
        assert!(details.chars().count() <= 128 && state.chars().count() <= 128);
    }
}
