use std::path::Path;
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OptionalExtension, params};
use serde::Serialize;

use crate::Result;

/// Versions kept per file.
const HISTORY_PER_FILE: u32 = 40;
/// Larger contents are not recorded.
const HISTORY_MAX_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: i64,
    /// Milliseconds since the Unix epoch.
    pub saved_at: i64,
    pub size: i64,
}

pub struct StateDb {
    connection: Mutex<Connection>,
}

fn now_millis() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or_default()
}

impl StateDb {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        Self::initialize(Connection::open(path)?)
    }

    pub fn in_memory() -> Result<Self> {
        Self::initialize(Connection::open_in_memory()?)
    }

    fn initialize(connection: Connection) -> Result<Self> {
        connection.busy_timeout(Duration::from_secs(5))?;
        connection.execute_batch(
            "PRAGMA journal_mode = WAL;
             CREATE TABLE IF NOT EXISTS recent (path TEXT PRIMARY KEY, opened_at INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS trusted (path TEXT PRIMARY KEY);
             CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
             CREATE TABLE IF NOT EXISTS history (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 path TEXT NOT NULL,
                 saved_at INTEGER NOT NULL,
                 content TEXT NOT NULL
             );
             CREATE INDEX IF NOT EXISTS history_path ON history (path, id);",
        )?;
        Ok(Self {
            connection: Mutex::new(connection),
        })
    }

    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.connection
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
    }

    pub fn add_recent(&self, path: &str) -> Result<()> {
        // Always later than every other entry, also within the same millisecond.
        self.lock().execute(
            "INSERT INTO recent (path, opened_at)
             VALUES (?1, max(?2, (SELECT coalesce(max(opened_at), 0) + 1 FROM recent)))
             ON CONFLICT (path) DO UPDATE SET opened_at = excluded.opened_at",
            params![path, now_millis()],
        )?;
        Ok(())
    }

    pub fn recent(&self, limit: u32) -> Result<Vec<String>> {
        let connection = self.lock();
        let mut statement = connection
            .prepare("SELECT path FROM recent ORDER BY opened_at DESC, rowid DESC LIMIT ?1")?;
        let rows = statement.query_map([limit], |row| row.get(0))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn remove_recent(&self, path: &str) -> Result<()> {
        self.lock()
            .execute("DELETE FROM recent WHERE path = ?1", [path])?;
        Ok(())
    }

    /// A folder is trusted when it or one of its parents was trusted.
    pub fn is_trusted(&self, path: &Path) -> Result<bool> {
        let connection = self.lock();
        let mut statement = connection.prepare("SELECT 1 FROM trusted WHERE path = ?1")?;
        for ancestor in path.ancestors() {
            if statement.exists([ancestor.to_string_lossy()])? {
                return Ok(true);
            }
        }
        Ok(false)
    }

    pub fn set_trusted(&self, path: &Path, trusted: bool) -> Result<()> {
        let sql = if trusted {
            "INSERT OR IGNORE INTO trusted (path) VALUES (?1)"
        } else {
            "DELETE FROM trusted WHERE path = ?1"
        };
        self.lock().execute(sql, [path.to_string_lossy()])?;
        Ok(())
    }

    pub fn get(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .lock()
            .query_row("SELECT value FROM kv WHERE key = ?1", [key], |row| {
                row.get(0)
            })
            .optional()?)
    }

    pub fn set(&self, key: &str, value: &str) -> Result<()> {
        self.lock().execute(
            "INSERT INTO kv (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = ?2",
            [key, value],
        )?;
        Ok(())
    }

    /// Records a version of a file, unless it equals the newest one.
    pub fn record_history(&self, path: &str, content: &str) -> Result<()> {
        if content.len() > HISTORY_MAX_BYTES {
            return Ok(());
        }
        let connection = self.lock();
        let newest: Option<String> = connection
            .query_row(
                "SELECT content FROM history WHERE path = ?1 ORDER BY id DESC LIMIT 1",
                [path],
                |row| row.get(0),
            )
            .optional()?;
        if newest.as_deref() == Some(content) {
            return Ok(());
        }
        connection.execute(
            "INSERT INTO history (path, saved_at, content) VALUES (?1, ?2, ?3)",
            params![path, now_millis(), content],
        )?;
        connection.execute(
            "DELETE FROM history WHERE path = ?1 AND id NOT IN
             (SELECT id FROM history WHERE path = ?1 ORDER BY id DESC LIMIT ?2)",
            params![path, HISTORY_PER_FILE],
        )?;
        Ok(())
    }

    pub fn history(&self, path: &str) -> Result<Vec<HistoryEntry>> {
        let connection = self.lock();
        let mut statement = connection.prepare(
            "SELECT id, saved_at, length(CAST(content AS BLOB)) FROM history
             WHERE path = ?1 ORDER BY id DESC",
        )?;
        let rows = statement.query_map([path], |row| {
            Ok(HistoryEntry {
                id: row.get(0)?,
                saved_at: row.get(1)?,
                size: row.get(2)?,
            })
        })?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn history_content(&self, id: i64) -> Result<Option<String>> {
        Ok(self
            .lock()
            .query_row("SELECT content FROM history WHERE id = ?1", [id], |row| {
                row.get(0)
            })
            .optional()?)
    }
}
