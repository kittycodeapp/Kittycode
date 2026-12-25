use serde::Serialize;

/// Error shape every command returns to the UI.
#[derive(Debug, Serialize)]
pub struct CommandError {
    pub kind: String,
    pub message: String,
}

impl CommandError {
    pub fn new(kind: &str, message: impl std::fmt::Display) -> Self {
        Self {
            kind: kind.to_string(),
            message: message.to_string(),
        }
    }

    pub fn other(message: impl std::fmt::Display) -> Self {
        Self::new("error", message)
    }
}

pub type CommandResult<T> = Result<T, CommandError>;

impl From<kittycode_fs::FsError> for CommandError {
    fn from(error: kittycode_fs::FsError) -> Self {
        Self::new(error.kind(), error)
    }
}

macro_rules! other_errors {
    ($($error:ty),+ $(,)?) => {$(
        impl From<$error> for CommandError {
            fn from(error: $error) -> Self {
                Self::other(error)
            }
        }
    )+};
}

other_errors!(
    kittycode_git::GitError,
    kittycode_settings::SettingsError,
    kittycode_terminal::TerminalError,
    kittycode_protocol::ConnectionError,
    kittycode_search::SearchError,
    kittycode_extensions::ExtensionError,
    tauri::Error,
);
