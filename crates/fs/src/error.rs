use std::path::PathBuf;

#[derive(Debug, thiserror::Error)]
pub enum FsError {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("this file is binary or not valid UTF-8, so it is not opened as text")]
    Binary,
    #[error("file is too large to edit ({size} bytes, limit {limit} bytes)")]
    TooLarge { size: u64, limit: u64 },
    #[error("the file changed on disk after it was opened")]
    Conflict,
    #[error("already exists: {0}")]
    AlreadyExists(PathBuf),
    #[error("{0}")]
    Invalid(String),
    #[error("could not move to trash: {0}")]
    Trash(String),
    #[error("file watcher failed: {0}")]
    Watch(String),
}

impl FsError {
    /// Stable identifier the UI can branch on.
    pub fn kind(&self) -> &'static str {
        match self {
            Self::Io(error) if error.kind() == std::io::ErrorKind::NotFound => "notFound",
            Self::Io(error) if error.kind() == std::io::ErrorKind::PermissionDenied => "denied",
            Self::Io(_) => "io",
            Self::Binary => "binary",
            Self::TooLarge { .. } => "tooLarge",
            Self::Conflict => "conflict",
            Self::AlreadyExists(_) => "exists",
            Self::Invalid(_) => "invalid",
            Self::Trash(_) => "trash",
            Self::Watch(_) => "watch",
        }
    }
}

pub type Result<T> = std::result::Result<T, FsError>;
