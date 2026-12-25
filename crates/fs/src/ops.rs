use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};

use crate::error::{FsError, Result};

fn exists(path: &Path) -> bool {
    // `symlink_metadata` also reports dangling symlinks, which `exists()` does not.
    fs::symlink_metadata(path).is_ok()
}

/// Creates an empty file, failing if anything already exists at `path`.
pub fn create_file(path: &Path) -> Result<()> {
    if exists(path) {
        return Err(FsError::AlreadyExists(path.to_path_buf()));
    }
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    OpenOptions::new().write(true).create_new(true).open(path)?;
    Ok(())
}

pub fn create_dir(path: &Path) -> Result<()> {
    if exists(path) {
        return Err(FsError::AlreadyExists(path.to_path_buf()));
    }
    fs::create_dir_all(path)?;
    Ok(())
}

fn refuse_nesting(from: &Path, to: &Path) -> Result<()> {
    if to != from && to.starts_with(from) {
        return Err(FsError::Invalid(
            "a folder cannot be moved or copied into itself".into(),
        ));
    }
    Ok(())
}

/// Renames or moves a file or folder without overwriting an existing target.
pub fn rename(from: &Path, to: &Path) -> Result<()> {
    refuse_nesting(from, to)?;
    if exists(to) {
        // Case-only renames on case-insensitive volumes resolve to the same file.
        let same = match (dunce::canonicalize(from), dunce::canonicalize(to)) {
            (Ok(a), Ok(b)) => {
                a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase()
                    && from.to_string_lossy().to_lowercase() == to.to_string_lossy().to_lowercase()
            }
            _ => false,
        };
        if !same {
            return Err(FsError::AlreadyExists(to.to_path_buf()));
        }
    }
    fs::rename(from, to)?;
    Ok(())
}

/// Copies a file or folder recursively without overwriting. Symlinks are copied as links.
pub fn copy(from: &Path, to: &Path) -> Result<()> {
    refuse_nesting(from, to)?;
    if exists(to) {
        return Err(FsError::AlreadyExists(to.to_path_buf()));
    }
    copy_recursive(from, to)
}

fn copy_recursive(from: &Path, to: &Path) -> Result<()> {
    let metadata = fs::symlink_metadata(from)?;
    if metadata.file_type().is_symlink() {
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(fs::read_link(from)?, to)?;
            return Ok(());
        }
        #[cfg(not(unix))]
        {
            return Err(FsError::Invalid(
                "copying symlinks is not supported here".into(),
            ));
        }
    }
    if metadata.is_dir() {
        fs::create_dir(to)?;
        for entry in fs::read_dir(from)? {
            let entry = entry?;
            copy_recursive(&entry.path(), &to.join(entry.file_name()))?;
        }
    } else {
        fs::copy(from, to)?;
    }
    Ok(())
}

/// Returns `path`, or a "name copy.ext" variant of it that does not exist yet.
pub fn unique_sibling(path: &Path) -> PathBuf {
    if !exists(path) {
        return path.to_path_buf();
    }
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let stem = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let extension = path.extension().map(|s| s.to_string_lossy().into_owned());
    let mut index = 1u32;
    loop {
        let suffix = if index == 1 {
            " copy".to_string()
        } else {
            format!(" copy {index}")
        };
        let name = match &extension {
            Some(extension) => format!("{stem}{suffix}.{extension}"),
            None => format!("{stem}{suffix}"),
        };
        let candidate = parent.join(name);
        if !exists(&candidate) {
            return candidate;
        }
        index += 1;
    }
}

/// Moves a file or folder to the system trash. Nothing is ever deleted permanently.
pub fn trash_path(path: &Path) -> Result<()> {
    trash::delete(path).map_err(|error| FsError::Trash(error.to_string()))
}
