use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{Result, SettingsError};

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ConfigFile {
    Settings,
    Keybindings,
}

impl ConfigFile {
    fn name(self) -> &'static str {
        match self {
            Self::Settings => "settings.json",
            Self::Keybindings => "keybindings.json",
        }
    }
}

pub struct ConfigStore {
    directory: PathBuf,
    /// Held while a file is read, changed and written again.
    changing: Mutex<()>,
}

impl ConfigStore {
    pub fn new(directory: impl Into<PathBuf>) -> Self {
        Self {
            directory: directory.into(),
            changing: Mutex::new(()),
        }
    }

    pub fn path(&self, file: ConfigFile) -> PathBuf {
        self.directory.join(file.name())
    }

    pub fn directory(&self) -> &Path {
        &self.directory
    }

    /// Loads a file. A missing file is an empty object; a broken one is an error, so that the
    /// user's hand edits are never silently replaced with defaults.
    pub fn load(&self, file: ConfigFile) -> Result<Value> {
        let text = match fs::read_to_string(self.path(file)) {
            Ok(text) => text,
            Err(error) if error.kind() == ErrorKind::NotFound => {
                return Ok(Value::Object(Map::new()));
            }
            Err(error) => return Err(error.into()),
        };
        if text.trim().is_empty() {
            return Ok(Value::Object(Map::new()));
        }
        serde_json::from_str(&text).map_err(|source| SettingsError::Parse {
            file: file.name().into(),
            source,
        })
    }

    /// Sets one key, or removes it, in the file as it is now on disk, so that changes made by
    /// hand or by another window since it was last read are kept. Returns the new contents.
    pub fn update(&self, file: ConfigFile, key: &str, value: Option<Value>) -> Result<Value> {
        let _changing = self.changing.lock().unwrap_or_else(PoisonError::into_inner);
        let Value::Object(mut entries) = self.load(file)? else {
            return Err(SettingsError::NotAnObject(file.name().into()));
        };
        match value {
            Some(value) => entries.insert(key.into(), value),
            None => entries.remove(key),
        };
        let entries = Value::Object(entries);
        self.save(file, &entries)?;
        Ok(entries)
    }

    pub fn save(&self, file: ConfigFile, value: &Value) -> Result<()> {
        fs::create_dir_all(&self.directory)?;
        let mut text = serde_json::to_string_pretty(value)?;
        text.push('\n');
        purrsmith_fs::write_atomic(&self.path(file), text.as_bytes())?;
        Ok(())
    }
}
