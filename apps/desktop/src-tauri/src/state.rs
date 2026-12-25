use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::Instant;

use kittycode_extensions::Registry;
use kittycode_fs::WorkspaceWatcher;
use kittycode_protocol::Connection;
use kittycode_settings::{ConfigStore, StateDb};
use kittycode_terminal::TerminalManager;

/// Locks a mutex; a panic elsewhere must not take the whole IDE down with it.
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Everything that belongs to one window, released when it closes.
#[derive(Default)]
pub struct WindowState {
    pub roots: Vec<PathBuf>,
    pub initial_folders: Vec<String>,
    pub watcher: Option<WorkspaceWatcher>,
    /// Cached file list for quick open, dropped when files are added or removed.
    pub files: Option<Arc<Vec<(String, String)>>>,
    pub searches: HashMap<u64, Arc<AtomicBool>>,
    pub terminals: Vec<u64>,
    pub connections: HashMap<u64, Connection>,
}

pub struct AppState {
    env: OnceLock<HashMap<String, String>>,
    pub config: ConfigStore,
    pub db: StateDb,
    pub extensions: Mutex<Registry>,
    pub terminals: TerminalManager,
    pub windows: Mutex<HashMap<String, WindowState>>,
    pub started: Instant,
    ids: AtomicU64,
}

impl AppState {
    pub fn new(
        config_dir: PathBuf,
        data_dir: &Path,
        started: Instant,
    ) -> Result<Self, kittycode_settings::SettingsError> {
        Ok(Self {
            env: OnceLock::new(),
            db: StateDb::open(&data_dir.join("state.db"))?,
            extensions: Mutex::new(Registry::new(
                data_dir.join("extensions"),
                env!("CARGO_PKG_VERSION"),
            )),
            config: ConfigStore::new(config_dir),
            terminals: TerminalManager::default(),
            windows: Mutex::default(),
            started,
            ids: AtomicU64::new(1),
        })
    }

    pub fn next_id(&self) -> u64 {
        self.ids.fetch_add(1, Ordering::Relaxed)
    }

    /// The environment for child processes. Finding it out can take a moment on macOS; callers
    /// wait here until it is known.
    pub fn env(&self) -> &HashMap<String, String> {
        self.env.get_or_init(crate::env::resolve)
    }

    pub fn path(&self) -> &str {
        self.env().get("PATH").map_or("", String::as_str)
    }

    pub fn roots(&self, window: &str) -> Vec<PathBuf> {
        lock(&self.windows)
            .get(window)
            .map(|w| w.roots.clone())
            .unwrap_or_default()
    }

    /// True when the window has folders open and all of them are trusted.
    pub fn is_window_trusted(&self, window: &str) -> bool {
        let roots = self.roots(window);
        !roots.is_empty()
            && roots
                .iter()
                .all(|root| self.db.is_trusted(root).unwrap_or(false))
    }

    pub fn close_window(&self, window: &str) {
        let Some(state) = lock(&self.windows).remove(window) else {
            return;
        };
        for flag in state.searches.values() {
            flag.store(true, Ordering::Relaxed);
        }
        for id in &state.terminals {
            self.terminals.kill(*id);
        }
        // Dropping the connections stops language servers and debug adapters.
    }
}
