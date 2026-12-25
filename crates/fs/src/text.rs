use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::error::{FsError, Result};

/// Largest file that is loaded into the editor.
pub const MAX_TEXT_FILE_SIZE: u64 = 20 * 1024 * 1024;

const BOM: &[u8] = &[0xEF, 0xBB, 0xBF];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Eol {
    Lf,
    Crlf,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub content: String,
    pub bom: bool,
    pub eol: Eol,
    /// Opaque version of the file on disk, used to detect external modifications.
    pub stamp: String,
    pub readonly: bool,
}

/// Returns the version stamp of a file (modification time in nanoseconds plus size).
pub fn stamp_of(path: &Path) -> Result<String> {
    let metadata = fs::metadata(path)?;
    let nanos = metadata
        .modified()?
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_nanos())
        .unwrap_or_default();
    Ok(format!("{nanos}-{}", metadata.len()))
}

fn detect_eol(content: &str) -> Eol {
    let total = content.bytes().filter(|byte| *byte == b'\n').count();
    let crlf = content.matches("\r\n").count();
    if crlf * 2 > total { Eol::Crlf } else { Eol::Lf }
}

/// Reads a UTF-8 text file. Binary and non-UTF-8 files are rejected so that they can never be
/// written back lossily.
pub fn read_text(path: &Path) -> Result<TextFile> {
    let metadata = fs::metadata(path)?;
    if !metadata.is_file() {
        return Err(FsError::Invalid(format!(
            "not a regular file: {}",
            path.display()
        )));
    }
    if metadata.len() > MAX_TEXT_FILE_SIZE {
        return Err(FsError::TooLarge {
            size: metadata.len(),
            limit: MAX_TEXT_FILE_SIZE,
        });
    }
    // Take the stamp before reading: a write that races with the read is then seen as a change.
    let stamp = stamp_of(path)?;
    let mut bytes = Vec::with_capacity(metadata.len() as usize);
    File::open(path)?.read_to_end(&mut bytes)?;
    let bom = bytes.starts_with(BOM);
    if bom {
        bytes.drain(..BOM.len());
    }
    if bytes.contains(&0) {
        return Err(FsError::Binary);
    }
    let content = String::from_utf8(bytes).map_err(|_| FsError::Binary)?;
    let eol = detect_eol(&content);
    Ok(TextFile {
        content,
        bom,
        eol,
        stamp,
        readonly: metadata.permissions().readonly(),
    })
}

fn temporary_sibling(target: &Path) -> Result<PathBuf> {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let parent = target
        .parent()
        .ok_or_else(|| FsError::Invalid("path has no parent directory".into()))?;
    let name = target
        .file_name()
        .ok_or_else(|| FsError::Invalid("path has no file name".into()))?
        .to_string_lossy();
    let unique = COUNTER.fetch_add(1, Ordering::Relaxed);
    Ok(parent.join(format!(
        ".{name}.kittycode-{}-{unique}.tmp",
        std::process::id()
    )))
}

/// Replaces `path` with `bytes` atomically, keeping permissions and following symlinks.
pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<()> {
    // Writing through a symlink must update its target, not replace the link with a file.
    let target = match fs::symlink_metadata(path) {
        Ok(metadata) if metadata.file_type().is_symlink() => dunce::canonicalize(path)?,
        _ => path.to_path_buf(),
    };
    let permissions = fs::metadata(&target)
        .ok()
        .map(|metadata| metadata.permissions());
    if permissions
        .as_ref()
        .is_some_and(|permissions| permissions.readonly())
    {
        return Err(FsError::Io(std::io::Error::new(
            std::io::ErrorKind::PermissionDenied,
            "file is read-only",
        )));
    }

    let temporary = temporary_sibling(&target)?;
    let result = (|| -> Result<()> {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        file.write_all(bytes)?;
        if let Some(permissions) = permissions {
            file.set_permissions(permissions)?;
        }
        file.sync_all()?;
        fs::rename(&temporary, &target)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

/// Saves editor content. When `expected_stamp` is given and the file on disk no longer matches
/// it, nothing is written and [`FsError::Conflict`] is returned.
pub fn write_text(
    path: &Path,
    content: &str,
    bom: bool,
    expected_stamp: Option<&str>,
) -> Result<String> {
    if let Some(expected) = expected_stamp {
        match stamp_of(path) {
            Ok(current) if current != expected => return Err(FsError::Conflict),
            // A deleted file is simply recreated by the save.
            _ => {}
        }
    }
    let mut bytes = Vec::with_capacity(content.len() + BOM.len());
    if bom {
        bytes.extend_from_slice(BOM);
    }
    bytes.extend_from_slice(content.as_bytes());
    write_atomic(path, &bytes)?;
    stamp_of(path)
}
