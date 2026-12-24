//! Debounced workspace watching.
//!
//! On macOS a single recursive FSEvents stream is cheap. On Linux every directory needs its own
//! inotify watch, so ignored trees such as `node_modules` and `target` are skipped there.

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};

use crate::error::{FsError, Result};

const DEBOUNCE: Duration = Duration::from_millis(150);

/// True for paths whose changes are never interesting to the UI.
///
/// Inside `.git` only `HEAD`, `index` and `refs` matter (they drive the Git view).
pub fn is_noise_path(path: &Path) -> bool {
    let mut components = path.components().peekable();
    while let Some(component) = components.next() {
        let Component::Normal(name) = component else {
            continue;
        };
        if name == "node_modules" || name == "target" {
            return true;
        }
        if name == ".git" {
            return match components.peek() {
                Some(Component::Normal(next)) => {
                    !(*next == "HEAD" || *next == "index" || *next == "refs")
                }
                _ => true,
            };
        }
    }
    path.extension().is_some_and(|extension| extension == "tmp")
        && path.to_string_lossy().contains(".purrsmith-")
}

pub struct WorkspaceWatcher {
    _watcher: Arc<Mutex<RecommendedWatcher>>,
}

impl WorkspaceWatcher {
    /// Watches all `roots` and calls `on_change` with batches of changed paths.
    pub fn new(
        roots: &[PathBuf],
        on_change: impl Fn(Vec<PathBuf>) + Send + 'static,
    ) -> Result<Self> {
        let (sender, receiver) = mpsc::channel::<Event>();
        let watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
            if let Ok(event) = event {
                let _ = sender.send(event);
            }
        })
        .map_err(|error| FsError::Watch(error.to_string()))?;
        let watcher = Arc::new(Mutex::new(watcher));

        for root in roots {
            add_tree(&watcher, root)?;
        }

        let weak = Arc::downgrade(&watcher);
        thread::spawn(move || {
            let mut pending = BTreeSet::new();
            loop {
                let next = if pending.is_empty() {
                    receiver.recv().map_err(|_| RecvTimeoutError::Disconnected)
                } else {
                    receiver.recv_timeout(DEBOUNCE)
                };
                match next {
                    Ok(event) => {
                        if matches!(event.kind, EventKind::Access(_)) {
                            continue;
                        }
                        if let (EventKind::Create(_), Some(watcher)) = (event.kind, weak.upgrade())
                        {
                            for path in &event.paths {
                                if cfg!(target_os = "linux")
                                    && path.is_dir()
                                    && !is_noise_path(path)
                                {
                                    let _ = add_tree(&watcher, path);
                                }
                            }
                        }
                        pending.extend(event.paths.into_iter().filter(|p| !is_noise_path(p)));
                        // Do not starve the UI while something writes continuously.
                        if pending.len() > 500 {
                            on_change(std::mem::take(&mut pending).into_iter().collect());
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => {
                        on_change(std::mem::take(&mut pending).into_iter().collect());
                    }
                    Err(RecvTimeoutError::Disconnected) => break,
                }
            }
        });

        Ok(Self { _watcher: watcher })
    }
}

fn add_tree(watcher: &Arc<Mutex<RecommendedWatcher>>, root: &Path) -> Result<()> {
    let mut watcher = watcher
        .lock()
        .map_err(|_| FsError::Watch("watcher poisoned".into()))?;
    if !cfg!(target_os = "linux") {
        return watcher
            .watch(root, RecursiveMode::Recursive)
            .map_err(|error| FsError::Watch(error.to_string()));
    }

    watcher
        .watch(root, RecursiveMode::NonRecursive)
        .map_err(|error| FsError::Watch(error.to_string()))?;
    let directories = ignore::WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| {
            let name = entry.file_name();
            name != "node_modules" && name != "target" && name != ".git"
        })
        .build()
        .filter_map(std::result::Result::ok)
        .filter(|entry| entry.depth() > 0 && entry.file_type().is_some_and(|kind| kind.is_dir()))
        .take(8_000);
    for entry in directories {
        // Running out of inotify watches must not stop the IDE from working.
        let _ = watcher.watch(entry.path(), RecursiveMode::NonRecursive);
    }
    for extra in [".git", ".git/refs/heads"] {
        let path = root.join(extra);
        if path.is_dir() {
            let _ = watcher.watch(&path, RecursiveMode::NonRecursive);
        }
    }
    Ok(())
}
