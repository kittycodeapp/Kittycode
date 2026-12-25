use std::path::Path;

use kittycode_settings::{ConfigFile, ConfigStore, SettingsError, StateDb};
use serde_json::json;

#[test]
fn settings_round_trip_and_broken_files_are_reported() {
    let dir = tempfile::tempdir().unwrap();
    let store = ConfigStore::new(dir.path().join("config"));
    assert_eq!(store.load(ConfigFile::Settings).unwrap(), json!({}));
    store
        .save(
            ConfigFile::Settings,
            &json!({ "workbench.theme": "sakura" }),
        )
        .unwrap();
    assert_eq!(
        store.load(ConfigFile::Settings).unwrap()["workbench.theme"],
        "sakura"
    );

    std::fs::write(store.path(ConfigFile::Settings), "{ broken").unwrap();
    assert!(matches!(
        store.load(ConfigFile::Settings),
        Err(SettingsError::Parse { .. })
    ));
}

#[test]
fn state_persists_across_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("state.db");
    {
        let db = StateDb::open(&path).unwrap();
        db.add_recent("/a").unwrap();
        db.add_recent("/b").unwrap();
        db.add_recent("/a").unwrap();
        db.set("layout", "{}").unwrap();
        db.set_trusted(Path::new("/projects"), true).unwrap();
    }
    let db = StateDb::open(&path).unwrap();
    assert_eq!(db.recent(10).unwrap(), ["/a", "/b"]);
    assert_eq!(db.get("layout").unwrap().as_deref(), Some("{}"));
    assert!(db.is_trusted(Path::new("/projects/app")).unwrap());
    assert!(!db.is_trusted(Path::new("/projects-evil")).unwrap());
    db.set_trusted(Path::new("/projects"), false).unwrap();
    assert!(!db.is_trusted(Path::new("/projects/app")).unwrap());
}

#[test]
fn history_deduplicates_and_is_capped() {
    let db = StateDb::in_memory().unwrap();
    db.record_history("/f", "v0").unwrap();
    db.record_history("/f", "v0").unwrap();
    assert_eq!(db.history("/f").unwrap().len(), 1);
    for i in 1..60 {
        db.record_history("/f", &format!("v{i}")).unwrap();
    }
    let entries = db.history("/f").unwrap();
    assert_eq!(entries.len(), 40);
    assert_eq!(
        db.history_content(entries[0].id).unwrap().as_deref(),
        Some("v59")
    );
}

#[test]
fn an_update_keeps_what_changed_on_disk_meanwhile() {
    let dir = tempfile::tempdir().unwrap();
    let store = ConfigStore::new(dir.path());
    store
        .update(ConfigFile::Settings, "a", Some(json!(1)))
        .unwrap();
    // Edited by hand in between.
    std::fs::write(
        store.path(ConfigFile::Settings),
        r#"{"a":1,"by.hand":true}"#,
    )
    .unwrap();
    let saved = store
        .update(ConfigFile::Settings, "b", Some(json!(2)))
        .unwrap();
    assert_eq!(saved, json!({ "a": 1, "b": 2, "by.hand": true }));
    let saved = store.update(ConfigFile::Settings, "a", None).unwrap();
    assert_eq!(saved, json!({ "b": 2, "by.hand": true }));

    std::fs::write(store.path(ConfigFile::Settings), "[]").unwrap();
    assert!(
        store
            .update(ConfigFile::Settings, "a", Some(json!(1)))
            .is_err()
    );
    assert_eq!(
        std::fs::read_to_string(store.path(ConfigFile::Settings)).unwrap(),
        "[]"
    );
}
