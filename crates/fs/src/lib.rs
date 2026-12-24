//! Workspace file operations for Purrsmith.
//!
//! Every operation that writes is designed to be non-destructive: saves are atomic, creates and
//! renames refuse to overwrite, and deletes go to the operating system trash.

mod error;
mod ops;
mod text;
mod tree;
mod watch;

pub use error::{FsError, Result};
pub use ops::{copy, create_dir, create_file, rename, trash_path, unique_sibling};
pub use text::{Eol, MAX_TEXT_FILE_SIZE, TextFile, read_text, stamp_of, write_atomic, write_text};
pub use tree::{DirEntry, EntryKind, list_dir};
pub use watch::{WorkspaceWatcher, is_noise_path};
