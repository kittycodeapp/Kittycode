use std::fs;

use kittycode_extensions::market::{self, Entry};
use kittycode_extensions::{Permission, Registry, Status};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn manifest(version: &str, permissions: &[&str]) -> String {
    json!({
        "publisher": "test", "name": "sample", "version": version, "displayName": "Sample",
        "engines": { "kittycode": ">=0.1.0" }, "main": "main.js", "permissions": permissions,
    })
    .to_string()
}

fn bundle(files: &Value) -> Vec<u8> {
    serde_json::to_vec(&json!({ "files": files })).unwrap()
}

fn package(version: &str, permissions: &[&str]) -> Vec<u8> {
    bundle(&json!({
        "extension.json": manifest(version, permissions),
        "main.js": "// code",
        "themes/dark.json": "{}",
    }))
}

/// The index entry that describes `bytes`.
fn entry(bytes: &[u8], version: &str, permissions: &[Permission]) -> Entry {
    Entry {
        id: "test.sample".into(),
        publisher: "test".into(),
        display_name: "Sample".into(),
        description: String::new(),
        version: version.into(),
        license: "MIT".into(),
        permissions: permissions.to_vec(),
        file: format!("test.sample-{version}.kcx.json"),
        size: bytes.len() as u64,
        sha256: Sha256::digest(bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect(),
    }
}

#[test]
fn a_link_names_an_extension_and_nothing_else() {
    let id = |link| market::requested_id(link);
    assert_eq!(id("kittycode://install/test.sample"), Some("test.sample"));
    assert_eq!(id("kittycode://install/test.sample/"), Some("test.sample"));
    for link in [
        "kittycode://install/",
        "kittycode://install/sample",
        "kittycode://install/test.sample?from=https://example.com",
        "kittycode://install/test.sample/../../x",
        "kittycode://install/..",
        "kittycode://install/Test.Sample",
        "kittycode://open/test.sample",
        "https://install/test.sample",
    ] {
        assert_eq!(id(link), None, "{link}");
    }
}

#[test]
fn finds_an_entry_and_ignores_others_it_cannot_read() {
    let bytes = package("1.0.0", &[]);
    let index = json!({ "extensions": [
        { "id": "test.later", "permissions": ["something.new"] },
        entry(&bytes, "1.0.0", &[]),
    ]})
    .to_string();
    assert_eq!(
        market::find(&index, "test.sample").unwrap().version,
        "1.0.0"
    );
    assert!(market::find(&index, "test.later").is_err());
    assert!(market::find(&index, "test.unknown").is_err());

    let mut elsewhere = entry(&bytes, "1.0.0", &[]);
    elsewhere.file = "../../other.json".into();
    let index = json!({ "extensions": [elsewhere] }).to_string();
    assert!(market::find(&index, "test.sample").is_err());
}

#[test]
fn lists_what_can_be_read_and_each_extension_once() {
    let bytes = package("1.0.0", &[]);
    let mut elsewhere = entry(&bytes, "1.0.0", &[]);
    elsewhere.id = "test.elsewhere".into();
    elsewhere.file = "../../other.json".into();
    let index = json!({ "extensions": [
        { "id": "test.later", "permissions": ["something.new"] },
        { "id": "not an id" },
        elsewhere,
        entry(&bytes, "1.0.0", &[]),
        entry(&bytes, "2.0.0", &[]),
    ]})
    .to_string();
    let listed = market::list(&index).unwrap();
    let versions: Vec<_> = listed.iter().map(|e| (&*e.id, &*e.version)).collect();
    assert_eq!(versions, [("test.sample", "1.0.0")]);
    assert!(market::list("{}").is_err());
    assert!(market::list("not json").is_err());
}

#[test]
fn counts_the_downloads_of_all_versions_together() {
    let asset = |name: &str, count: u64| json!({ "name": name, "download_count": count });
    let release = json!({ "assets": [
        asset("test.sample-1.0.0.kcx.json", 2),
        asset("test.sample-1.1.0-beta-2.kcx.json", 3),
        asset("test.two-words-1.0.0.kcx.json", 5),
        asset("index.json", 100),
    ]})
    .to_string();
    let counts = market::download_counts(&release);
    assert_eq!(counts.get("test.sample"), Some(&5));
    assert_eq!(counts.get("test.two-words"), Some(&5));
    assert_eq!(counts.len(), 2);
    assert!(market::download_counts("not json").is_empty());
}

#[test]
fn installs_and_updates_from_a_package() {
    let dir = tempfile::tempdir().unwrap();
    let installed_dir = dir.path().join("installed");
    let registry = Registry::new(&installed_dir, "0.1.0");

    let bytes = package("1.0.0", &["editor.read"]);
    let installed = registry
        .install_bundle(&bytes, &entry(&bytes, "1.0.0", &[Permission::EditorRead]))
        .unwrap();
    assert_eq!(installed.id, "test.sample");
    assert!(!installed.enabled);
    assert!(installed_dir.join("test.sample/themes/dark.json").is_file());

    assert_eq!(
        registry.status_of(&entry(&bytes, "1.0.0", &[])),
        Status::Installed
    );
    assert_eq!(
        registry.status_of(&entry(&bytes, "0.9.0", &[])),
        Status::Installed
    );

    let bytes = package("1.1.0", &["editor.read"]);
    assert_eq!(
        registry.status_of(&entry(&bytes, "1.1.0", &[])),
        Status::Update
    );
    registry
        .install_bundle(&bytes, &entry(&bytes, "1.1.0", &[Permission::EditorRead]))
        .unwrap();
    assert_eq!(registry.list().extensions[0].manifest.version, "1.1.0");
    // Nothing is left of the unpacking.
    let folders: Vec<_> = fs::read_dir(&installed_dir)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        .filter(|name| name.starts_with('.'))
        .collect();
    assert!(folders.is_empty(), "{folders:?}");
}

#[test]
fn refuses_a_package_that_is_not_the_one_listed() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    let good = package("1.0.0", &[]);
    let listed = entry(&good, "1.0.0", &[]);

    // Other bytes of the same length.
    let mut tampered = good.clone();
    let at = tampered.windows(4).position(|w| w == b"code").unwrap();
    tampered[at] = b'C';
    assert!(registry.install_bundle(&tampered, &listed).is_err());

    // Asks for more than the user was shown.
    let greedy = package("1.0.0", &["workspace.write"]);
    assert!(
        registry
            .install_bundle(&greedy, &entry(&greedy, "1.0.0", &[]))
            .is_err()
    );
    // Another version than listed.
    assert!(
        registry
            .install_bundle(&good, &entry(&good, "2.0.0", &[]))
            .is_err()
    );
    assert!(registry.list().extensions.is_empty());
}

#[test]
fn refuses_paths_that_leave_the_folder_or_mean_different_things() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    for path in [
        "../escape.js",
        "/etc/escape.js",
        "a/../../escape.js",
        "a\\..\\escape.js",
        "C:escape.js",
        "nul.js",
        "trailing.",
        ".hidden",
        "Main.js",
    ] {
        let bytes = bundle(&json!({
            "extension.json": manifest("1.0.0", &[]),
            "main.js": "// code",
            path: "x",
        }));
        assert!(
            registry
                .install_bundle(&bytes, &entry(&bytes, "1.0.0", &[]))
                .is_err(),
            "{path}"
        );
    }
    assert!(registry.list().extensions.is_empty());
    assert!(!dir.path().join("escape.js").exists());
    assert!(!dir.path().join("installed/escape.js").exists());
}
