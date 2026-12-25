use std::path::{Component, Path};

use semver::{Version, VersionReq};
use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Permission {
    #[serde(rename = "workspace.read")]
    WorkspaceRead,
    #[serde(rename = "workspace.write")]
    WorkspaceWrite,
    #[serde(rename = "editor.read")]
    EditorRead,
    #[serde(rename = "editor.write")]
    EditorWrite,
    #[serde(rename = "notifications")]
    Notifications,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Engines {
    pub kittycode: String,
}

/// Contents of `extension.json`.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub publisher: String,
    pub name: String,
    pub version: String,
    pub display_name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub license: String,
    pub engines: Engines,
    /// Script entry point. Extensions without one only contribute declarative data.
    #[serde(default)]
    pub main: Option<String>,
    #[serde(default)]
    pub permissions: Vec<Permission>,
    #[serde(default)]
    pub contributes: Value,
}

#[derive(Debug, thiserror::Error)]
pub enum ManifestError {
    #[error("invalid {field}: {reason}")]
    Invalid { field: &'static str, reason: String },
    #[error("needs KittyCode {required}, this is {actual}")]
    Incompatible { required: String, actual: String },
}

fn invalid(field: &'static str, reason: impl Into<String>) -> ManifestError {
    ManifestError::Invalid {
        field,
        reason: reason.into(),
    }
}

pub(crate) fn check_identifier(field: &'static str, value: &str) -> Result<(), ManifestError> {
    let ok = !value.is_empty()
        && value.len() <= 64
        && !value.starts_with('-')
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if ok {
        Ok(())
    } else {
        Err(invalid(field, "use lowercase letters, digits and '-'"))
    }
}

/// A path that stays inside the extension folder.
pub(crate) fn is_contained(path: &str) -> bool {
    !path.is_empty()
        && Path::new(path)
            .components()
            .all(|c| matches!(c, Component::Normal(_) | Component::CurDir))
}

impl Manifest {
    pub fn id(&self) -> String {
        format!("{}.{}", self.publisher, self.name)
    }

    pub fn validate(&self, host_version: &str) -> Result<(), ManifestError> {
        check_identifier("publisher", &self.publisher)?;
        check_identifier("name", &self.name)?;
        Version::parse(&self.version).map_err(|e| invalid("version", e.to_string()))?;
        if self.display_name.trim().is_empty() {
            return Err(invalid("displayName", "must not be empty"));
        }
        if let Some(main) = &self.main
            && !is_contained(main)
        {
            return Err(invalid(
                "main",
                "must be a relative path inside the extension",
            ));
        }
        let required = VersionReq::parse(&self.engines.kittycode)
            .map_err(|e| invalid("engines.kittycode", e.to_string()))?;
        let actual =
            Version::parse(host_version).map_err(|e| invalid("host version", e.to_string()))?;
        if !required.matches(&actual) {
            return Err(ManifestError::Incompatible {
                required: self.engines.kittycode.clone(),
                actual: host_version.into(),
            });
        }
        Ok(())
    }
}
