//! Persistent user configuration (JSON files) and IDE state (SQLite).

mod config;
mod state;

pub use config::{ConfigFile, ConfigStore};
pub use state::{HistoryEntry, StateDb};

#[derive(Debug, thiserror::Error)]
pub enum SettingsError {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("{file} is not valid JSON: {source}")]
    Parse {
        file: String,
        source: serde_json::Error,
    },
    #[error("{0} does not contain a JSON object")]
    NotAnObject(String),
    #[error("{0}")]
    Serialize(#[from] serde_json::Error),
    #[error("database error: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("{0}")]
    File(#[from] kittycode_fs::FsError),
}

pub type Result<T> = std::result::Result<T, SettingsError>;
