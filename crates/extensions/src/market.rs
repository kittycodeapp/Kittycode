//! Packages from the marketplace: what its index says about them, and the check that a download
//! is exactly that package before anything is unpacked.
//!
//! A package is one JSON file holding the extension's text files. `scripts/plugins.mjs` writes it
//! and the index; the limits here and there must match.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::manifest::{Manifest, Permission, check_identifier};
use crate::registry::ExtensionError;

pub const MAX_INDEX_BYTES: u64 = 2 * 1024 * 1024;
pub const MAX_BUNDLE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_BUNDLE_FILES: usize = 100;

/// Names Windows treats as devices, whatever their extension.
const RESERVED: [&str; 22] = [
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// One package as the index lists it.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: String,
    pub publisher: String,
    pub display_name: String,
    #[serde(default)]
    pub description: String,
    pub version: String,
    #[serde(default)]
    pub license: String,
    #[serde(default)]
    pub permissions: Vec<Permission>,
    /// The package's file name, next to the index.
    pub file: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Deserialize)]
struct Bundle {
    files: BTreeMap<String, String>,
}

fn refuse(reason: impl Into<String>) -> ExtensionError {
    ExtensionError::Package(reason.into())
}

/// Whether this names an extension as `publisher.name`.
pub fn is_id(id: &str) -> bool {
    id.split_once('.').is_some_and(|(publisher, name)| {
        check_identifier("publisher", publisher).is_ok() && check_identifier("name", name).is_ok()
    })
}

/// The extension a `kittycode://install/<publisher>.<name>` link asks for. The link names it and
/// nothing else: where to get it from is not for a web page to say.
pub fn requested_id(link: &str) -> Option<&str> {
    let id = link.strip_prefix("kittycode://install/")?;
    let id = id.strip_suffix('/').unwrap_or(id);
    is_id(id).then_some(id)
}

/// One entry of the index, if this version can read it and it names a plain file.
fn read_entry(entry: &Value, id: &str) -> Result<Entry, ExtensionError> {
    let entry: Entry = serde_json::from_value(entry.clone())
        .map_err(|error| refuse(format!("{id} needs a newer KittyCode ({error})")))?;
    let plain_name = entry.file.ends_with(".json")
        && !entry.file.starts_with('.')
        && entry
            .file
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b));
    if !plain_name || entry.size > MAX_BUNDLE_BYTES {
        return Err(refuse(format!(
            "the marketplace entry of {id} is not valid"
        )));
    }
    Ok(entry)
}

/// Looks an extension up in the index. Only the wanted entry has to be readable, so that a later
/// marketplace can list things this version does not know.
pub fn find(index: &str, id: &str) -> Result<Entry, ExtensionError> {
    let index: Value = serde_json::from_str(index)?;
    let entry = index["extensions"]
        .as_array()
        .and_then(|entries| entries.iter().find(|entry| entry["id"] == id))
        .filter(|_| is_id(id))
        .ok_or_else(|| refuse(format!("{id} is not in the marketplace")))?;
    read_entry(entry, id)
}

/// Everything the index lists, without the entries this version cannot read.
pub fn list(index: &str) -> Result<Vec<Entry>, ExtensionError> {
    let index: Value = serde_json::from_str(index)?;
    let entries = index["extensions"]
        .as_array()
        .ok_or_else(|| refuse("the marketplace index lists nothing"))?;
    let mut seen = HashSet::new();
    Ok(entries
        .iter()
        .filter_map(|entry| {
            let id = entry["id"].as_str().filter(|id| is_id(id))?;
            read_entry(entry, id).ok()
        })
        .filter(|entry| seen.insert(entry.id.clone()))
        .collect())
}

/// How often each extension was downloaded, all versions together, from what GitHub says about
/// the release that holds the packages. Its files are named `<id>-<version>.kcx.json`.
pub fn download_counts(release: &str) -> HashMap<String, u64> {
    let release: Value = serde_json::from_str(release).unwrap_or_default();
    let mut counts = HashMap::new();
    for asset in release["assets"].as_array().into_iter().flatten() {
        let id = asset["name"]
            .as_str()
            .and_then(|name| name.strip_suffix(".kcx.json"))
            .and_then(|name| {
                // A name may hold '-' itself, and so may a version after its own first one.
                name.match_indices('-')
                    .find(|(at, _)| semver::Version::parse(&name[at + 1..]).is_ok())
                    .map(|(at, _)| &name[..at])
            })
            .filter(|id| is_id(id));
        if let Some(id) = id {
            *counts.entry(id.to_string()).or_insert(0) +=
                asset["download_count"].as_u64().unwrap_or(0);
        }
    }
    counts
}

/// A file path that means the same on every system.
fn is_portable(path: &str) -> bool {
    path.split('/').all(|part| {
        let stem = part.split('.').next().unwrap_or_default();
        !part.is_empty()
            && !part.starts_with('.')
            && !part.ends_with('.')
            && part
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._".contains(&b))
            && !RESERVED.contains(&stem.to_ascii_lowercase().as_str())
    })
}

/// Writes the package into the empty folder `into`, after checking that it is the one the entry
/// describes. What the user was shown and what gets installed must be the same thing.
pub(crate) fn unpack(bytes: &[u8], entry: &Entry, into: &Path) -> Result<(), ExtensionError> {
    if bytes.len() as u64 != entry.size || entry.size > MAX_BUNDLE_BYTES {
        return Err(refuse("the download has the wrong size"));
    }
    let digest: String = Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect();
    if digest != entry.sha256.to_ascii_lowercase() {
        return Err(refuse("the download does not match its checksum"));
    }
    let bundle: Bundle = serde_json::from_slice(bytes)?;
    if bundle.files.len() > MAX_BUNDLE_FILES {
        return Err(refuse("the package has too many files"));
    }
    let manifest: Manifest = serde_json::from_str(
        bundle
            .files
            .get("extension.json")
            .ok_or_else(|| refuse("the package has no extension.json"))?,
    )?;
    let same_permissions = manifest
        .permissions
        .iter()
        .all(|p| entry.permissions.contains(p));
    if manifest.id() != entry.id || manifest.version != entry.version || !same_permissions {
        return Err(refuse("the package is not the one the marketplace lists"));
    }
    // Two names that differ only in case are one file on macOS and Windows.
    let mut seen = HashSet::new();
    for (path, content) in &bundle.files {
        if !is_portable(path) || !seen.insert(path.to_ascii_lowercase()) {
            return Err(refuse(format!("the package has an unusable path: {path}")));
        }
        let target = into.join(path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent)?;
        }
        fs::write(target, content)?;
    }
    Ok(())
}
