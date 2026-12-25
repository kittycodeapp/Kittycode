use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use semver::Version;
use serde::{Deserialize, Serialize};

use crate::manifest::{Manifest, ManifestError, Permission, is_contained};
use crate::market;

const MANIFEST: &str = "extension.json";
const MAX_PACKAGE_BYTES: u64 = 20 * 1024 * 1024;
const MAX_PACKAGE_FILES: usize = 2_000;

/// Writing into these would let an extension run code through Git, tasks or debug settings.
const PROTECTED: [&str; 3] = [".git", ".vscode", ".kittycode"];

#[derive(Debug, thiserror::Error)]
pub enum ExtensionError {
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("extension.json is not valid: {0}")]
    Json(#[from] serde_json::Error),
    #[error("{0}")]
    Manifest(#[from] ManifestError),
    #[error("{0}")]
    File(#[from] kittycode_fs::FsError),
    #[error("{0} is not installed")]
    NotInstalled(String),
    #[error("{0} is already installed")]
    AlreadyInstalled(String),
    #[error("permission denied: {0}")]
    Denied(String),
    #[error("{0}")]
    Package(String),
}

type Result<T> = std::result::Result<T, ExtensionError>;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct State {
    enabled: bool,
    /// Permissions the user approved when enabling.
    granted: Vec<Permission>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub id: String,
    pub manifest: Manifest,
    pub enabled: bool,
    /// The extension asks for more than the user has approved.
    pub needs_approval: bool,
}

/// How a package of the marketplace relates to what is installed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    New,
    Update,
    /// This version or a newer one.
    Installed,
}

#[derive(Debug, Serialize)]
pub struct Listing {
    pub extensions: Vec<Installed>,
    /// Folders that could not be loaded, with the reason.
    pub problems: Vec<String>,
}

pub struct Registry {
    directory: PathBuf,
    host_version: String,
}

impl Registry {
    pub fn new(directory: impl Into<PathBuf>, host_version: impl Into<String>) -> Self {
        Self {
            directory: directory.into(),
            host_version: host_version.into(),
        }
    }

    fn state_file(&self) -> PathBuf {
        self.directory.join("state.json")
    }

    fn states(&self) -> BTreeMap<String, State> {
        fs::read_to_string(self.state_file())
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            // An unreadable state file means nothing is enabled, which is the safe answer.
            .unwrap_or_default()
    }

    fn save_states(&self, states: &BTreeMap<String, State>) -> Result<()> {
        fs::create_dir_all(&self.directory)?;
        let text = serde_json::to_string_pretty(states)?;
        kittycode_fs::write_atomic(&self.state_file(), text.as_bytes())?;
        Ok(())
    }

    fn load_manifest(&self, directory: &Path) -> Result<Manifest> {
        let text = fs::read_to_string(directory.join(MANIFEST))?;
        let manifest: Manifest = serde_json::from_str(&text)?;
        manifest.validate(&self.host_version)?;
        Ok(manifest)
    }

    fn describe(&self, manifest: Manifest, states: &BTreeMap<String, State>) -> Installed {
        let id = manifest.id();
        let state = states.get(&id).cloned().unwrap_or_default();
        let needs_approval = manifest
            .permissions
            .iter()
            .any(|p| !state.granted.contains(p));
        Installed {
            enabled: state.enabled && !needs_approval,
            needs_approval,
            id,
            manifest,
        }
    }

    pub fn list(&self) -> Listing {
        let states = self.states();
        let mut listing = Listing {
            extensions: Vec::new(),
            problems: Vec::new(),
        };
        let Ok(entries) = fs::read_dir(&self.directory) else {
            return listing;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() || entry.file_name().to_string_lossy().starts_with('.') {
                continue;
            }
            match self.load_manifest(&path) {
                // The folder name is the identity; a mismatch would confuse uninstall.
                Ok(manifest) if entry.file_name().to_string_lossy() == manifest.id() => {
                    listing.extensions.push(self.describe(manifest, &states));
                }
                Ok(manifest) => listing.problems.push(format!(
                    "{}: folder name does not match id {}",
                    path.display(),
                    manifest.id()
                )),
                Err(error) => listing
                    .problems
                    .push(format!("{}: {error}", path.display())),
            }
        }
        listing.extensions.sort_by(|a, b| a.id.cmp(&b.id));
        listing
    }

    pub fn get(&self, id: &str) -> Result<Installed> {
        let directory = self.extension_dir(id)?;
        let manifest = self.load_manifest(&directory)?;
        Ok(self.describe(manifest, &self.states()))
    }

    fn extension_dir(&self, id: &str) -> Result<PathBuf> {
        let valid = !id.starts_with('.')
            && id
                .bytes()
                .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"-.".contains(&b));
        let directory = self.directory.join(id);
        if valid && !id.is_empty() && directory.is_dir() {
            Ok(directory)
        } else {
            Err(ExtensionError::NotInstalled(id.into()))
        }
    }

    /// Copies an extension folder into the registry. A new extension starts disabled. A newer
    /// version replaces the installed one and keeps what the user approved for it.
    pub fn install(&self, source: &Path) -> Result<Installed> {
        let manifest = self.load_manifest(source)?;
        let id = manifest.id();
        let target = self.directory.join(&id);
        let update = target.exists();
        if update {
            // An installed copy that cannot be read counts as older than anything.
            let newer = self.load_manifest(&target).map_or(true, |installed| {
                Version::parse(&manifest.version).ok() > Version::parse(&installed.version).ok()
            });
            if !newer {
                return Err(ExtensionError::AlreadyInstalled(id));
            }
        }
        fs::create_dir_all(&self.directory)?;
        let staging = self.directory.join(format!(".installing-{id}"));
        let previous = self.directory.join(format!(".replaced-{id}"));
        let _ = fs::remove_dir_all(&staging);
        let _ = fs::remove_dir_all(&previous);
        let mut budget = (MAX_PACKAGE_BYTES, MAX_PACKAGE_FILES);
        let replaced = copy_package(source, &staging, &mut budget).and_then(|()| {
            if update {
                fs::rename(&target, &previous)?;
            }
            fs::rename(&staging, &target).map_err(|error| {
                let _ = fs::rename(&previous, &target);
                error.into()
            })
        });
        let _ = fs::remove_dir_all(&staging);
        let _ = fs::remove_dir_all(&previous);
        replaced?;
        let mut states = self.states();
        if !update {
            states.remove(&id);
            self.save_states(&states)?;
        }
        Ok(self.describe(manifest, &states))
    }

    pub fn status_of(&self, entry: &market::Entry) -> Status {
        let version = |text: &str| Version::parse(text).ok();
        match self.get(&entry.id) {
            Ok(installed) if version(&installed.manifest.version) >= version(&entry.version) => {
                Status::Installed
            }
            Ok(_) => Status::Update,
            Err(_) => Status::New,
        }
    }

    /// Installs a package downloaded from the marketplace, once it is the one `entry` describes.
    pub fn install_bundle(&self, bytes: &[u8], entry: &market::Entry) -> Result<Installed> {
        if !market::is_id(&entry.id) {
            return Err(ExtensionError::Package(format!(
                "{} is not an id",
                entry.id
            )));
        }
        // Folders starting with '.' are not listed as extensions.
        let unpacked = self.directory.join(format!(".download-{}", entry.id));
        let _ = fs::remove_dir_all(&unpacked);
        fs::create_dir_all(&unpacked)?;
        let installed =
            market::unpack(bytes, entry, &unpacked).and_then(|()| self.install(&unpacked));
        let _ = fs::remove_dir_all(&unpacked);
        installed
    }

    pub fn uninstall(&self, id: &str) -> Result<()> {
        fs::remove_dir_all(self.extension_dir(id)?)?;
        let mut states = self.states();
        states.remove(id);
        self.save_states(&states)
    }

    /// Enabling approves the permissions listed in the manifest; the UI shows them first.
    pub fn set_enabled(&self, id: &str, enabled: bool) -> Result<Installed> {
        let manifest = self.load_manifest(&self.extension_dir(id)?)?;
        let mut states = self.states();
        let state = states.entry(id.to_string()).or_default();
        state.enabled = enabled;
        if enabled {
            state.granted.clone_from(&manifest.permissions);
        }
        self.save_states(&states)?;
        Ok(self.describe(manifest, &states))
    }

    /// Reads a file that ships with the extension.
    pub fn read_asset(&self, id: &str, relative: &str) -> Result<String> {
        if !is_contained(relative) {
            return Err(ExtensionError::Denied(format!(
                "{relative} is outside the extension"
            )));
        }
        let root = dunce::canonicalize(self.extension_dir(id)?)?;
        let path = dunce::canonicalize(root.join(relative))?;
        if !path.starts_with(&root) {
            return Err(ExtensionError::Denied(format!(
                "{relative} is outside the extension"
            )));
        }
        Ok(kittycode_fs::read_text(&path)?.content)
    }

    fn require(&self, id: &str, permission: Permission) -> Result<()> {
        let installed = self.get(id)?;
        if installed.enabled && installed.manifest.permissions.contains(&permission) {
            Ok(())
        } else {
            Err(ExtensionError::Denied(format!(
                "{id} may not use {permission:?}"
            )))
        }
    }

    /// Resolves a workspace path for an extension, refusing anything outside `roots`.
    pub fn workspace_path(
        &self,
        id: &str,
        permission: Permission,
        roots: &[PathBuf],
        path: &Path,
    ) -> Result<PathBuf> {
        self.require(id, permission)?;
        let denied = || ExtensionError::Denied(format!("{} is not accessible", path.display()));
        let resolved = match fs::symlink_metadata(path) {
            Ok(_) => dunce::canonicalize(path).map_err(|_| denied())?,
            // A new file: resolve its folder, which must already exist.
            Err(_) => {
                let parent = path.parent().ok_or_else(denied)?;
                let name = path.file_name().ok_or_else(denied)?;
                dunce::canonicalize(parent)
                    .map_err(|_| denied())?
                    .join(name)
            }
        };
        let relative = roots
            .iter()
            .filter_map(|root| dunce::canonicalize(root).ok())
            .find_map(|root| resolved.strip_prefix(&root).ok().map(Path::to_path_buf))
            .ok_or_else(denied)?;
        let protected = relative.components().any(|component| {
            let name = component.as_os_str().to_string_lossy().to_lowercase();
            // Windows drops dots and spaces at the end of a name: `.git.` is `.git` there.
            PROTECTED.contains(&name.trim_end_matches(['.', ' ']))
        });
        // Changing an open editor ends up on disk too, so it is held to the same rule.
        if permission != Permission::WorkspaceRead && protected {
            return Err(denied());
        }
        Ok(resolved)
    }
}

fn copy_package(from: &Path, to: &Path, budget: &mut (u64, usize)) -> Result<()> {
    fs::create_dir(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        let target = to.join(entry.file_name());
        if kind.is_symlink() {
            return Err(ExtensionError::Package(
                "packages must not contain symlinks".into(),
            ));
        }
        if kind.is_dir() {
            copy_package(&entry.path(), &target, budget)?;
            continue;
        }
        let size = entry.metadata()?.len();
        if size > budget.0 || budget.1 == 0 {
            return Err(ExtensionError::Package("the package is too large".into()));
        }
        *budget = (budget.0 - size, budget.1 - 1);
        fs::copy(entry.path(), target)?;
    }
    Ok(())
}
