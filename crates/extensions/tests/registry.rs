use std::fs;
use std::path::{Path, PathBuf};

use kittycode_extensions::{ExtensionError, Permission, Registry};

fn package(dir: &Path, permissions: &str) -> PathBuf {
    let source = dir.join("source");
    fs::create_dir_all(&source).unwrap();
    fs::write(source.join("main.js"), "// code").unwrap();
    fs::write(
        source.join("extension.json"),
        format!(
            r#"{{"publisher":"test","name":"sample","version":"1.0.0","displayName":"Sample",
                "engines":{{"kittycode":">=0.1.0"}},"main":"main.js","permissions":{permissions}}}"#
        ),
    )
    .unwrap();
    source
}

#[test]
fn install_enable_disable_uninstall() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    let source = package(dir.path(), r#"["workspace.read"]"#);

    let installed = registry.install(&source).unwrap();
    assert_eq!(installed.id, "test.sample");
    assert!(!installed.enabled && installed.needs_approval);
    assert!(matches!(
        registry.install(&source),
        Err(ExtensionError::AlreadyInstalled(_))
    ));

    assert!(registry.set_enabled("test.sample", true).unwrap().enabled);
    assert_eq!(
        registry.read_asset("test.sample", "main.js").unwrap(),
        "// code"
    );
    assert!(registry.read_asset("test.sample", "../state.json").is_err());
    assert!(!registry.set_enabled("test.sample", false).unwrap().enabled);

    registry.uninstall("test.sample").unwrap();
    assert!(registry.list().extensions.is_empty());
    assert!(registry.uninstall("..").is_err());
}

#[test]
fn an_update_that_asks_for_more_needs_new_approval() {
    let dir = tempfile::tempdir().unwrap();
    let installed_dir = dir.path().join("installed");
    let registry = Registry::new(&installed_dir, "0.1.0");
    registry.install(&package(dir.path(), "[]")).unwrap();
    registry.set_enabled("test.sample", true).unwrap();

    let manifest = installed_dir.join("test.sample/extension.json");
    let changed = fs::read_to_string(&manifest).unwrap().replace(
        r#""permissions":[]"#,
        r#""permissions":["workspace.write"]"#,
    );
    fs::write(&manifest, changed).unwrap();

    let extension = registry.get("test.sample").unwrap();
    assert!(!extension.enabled && extension.needs_approval);
}

#[cfg(unix)]
#[test]
fn workspace_access_is_confined_and_checked() {
    let dir = tempfile::tempdir().unwrap();
    let workspace = dir.path().join("workspace");
    fs::create_dir_all(workspace.join(".git")).unwrap();
    fs::write(workspace.join("file.txt"), "x").unwrap();
    fs::write(dir.path().join("secret.txt"), "secret").unwrap();
    std::os::unix::fs::symlink(dir.path().join("secret.txt"), workspace.join("link")).unwrap();
    let roots = vec![workspace.clone()];

    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    registry
        .install(&package(
            dir.path(),
            r#"["workspace.read","workspace.write"]"#,
        ))
        .unwrap();
    let read = Permission::WorkspaceRead;
    let write = Permission::WorkspaceWrite;
    let file = workspace.join("file.txt");
    assert!(
        registry
            .workspace_path("test.sample", read, &roots, &file)
            .is_err(),
        "disabled"
    );

    registry.set_enabled("test.sample", true).unwrap();
    assert!(
        registry
            .workspace_path("test.sample", read, &roots, &file)
            .is_ok()
    );
    assert!(
        registry
            .workspace_path("test.sample", write, &roots, &workspace.join("new"))
            .is_ok()
    );
    for escape in ["link", "../secret.txt"] {
        let path = workspace.join(escape);
        assert!(
            registry
                .workspace_path("test.sample", read, &roots, &path)
                .is_err(),
            "{escape}"
        );
    }
    let hook = workspace.join(".git/config");
    assert!(
        registry
            .workspace_path("test.sample", write, &roots, &hook)
            .is_err()
    );
    let editor = Permission::EditorWrite;
    assert!(
        registry
            .workspace_path("test.sample", editor, &roots, &file)
            .is_err()
    );
}

#[test]
fn rejects_bad_manifests() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    let source = package(dir.path(), r#"["network"]"#);
    assert!(registry.install(&source).is_err(), "unknown permission");

    for (from, to) in [
        (r#""main":"main.js""#, r#""main":"../main.js""#),
        (r#""publisher":"test""#, r#""publisher":"../x""#),
        (r#">=0.1.0"#, r#">=9.0.0"#),
    ] {
        let source = package(dir.path(), "[]");
        let manifest = source.join("extension.json");
        let text = fs::read_to_string(&manifest).unwrap().replace(from, to);
        fs::write(&manifest, text).unwrap();
        assert!(registry.install(&source).is_err(), "{to}");
    }
}

#[test]
fn a_newer_version_replaces_the_installed_one() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    let source = package(dir.path(), "[]");
    registry.install(&source).unwrap();
    registry.set_enabled("test.sample", true).unwrap();

    let manifest = source.join("extension.json");
    let text = fs::read_to_string(&manifest).unwrap();
    fs::write(&manifest, text.replace("1.0.0", "1.1.0")).unwrap();
    fs::write(source.join("main.js"), "// newer").unwrap();
    let updated = registry.install(&source).unwrap();
    assert_eq!(updated.manifest.version, "1.1.0");
    assert!(updated.enabled, "nothing new was asked for");
    assert_eq!(
        registry.read_asset("test.sample", "main.js").unwrap(),
        "// newer"
    );

    // Going back to an older version is refused.
    fs::write(&manifest, text).unwrap();
    assert!(matches!(
        registry.install(&source),
        Err(ExtensionError::AlreadyInstalled(_))
    ));

    // A version that wants more is installed but has to be approved first.
    let grown = fs::read_to_string(&manifest)
        .unwrap()
        .replace("1.0.0", "2.0.0")
        .replace(
            r#""permissions":[]"#,
            r#""permissions":["workspace.write"]"#,
        );
    fs::write(&manifest, grown).unwrap();
    let updated = registry.install(&source).unwrap();
    assert!(!updated.enabled && updated.needs_approval);
    assert_eq!(registry.list().extensions.len(), 1);
}

#[test]
fn editor_changes_cannot_reach_protected_folders() {
    let dir = tempfile::tempdir().unwrap();
    let workspace = dir.path().join("workspace");
    fs::create_dir_all(workspace.join(".GIT/hooks")).unwrap();
    fs::create_dir_all(workspace.join(".vscode")).unwrap();
    let roots = vec![workspace.clone()];
    let registry = Registry::new(dir.path().join("installed"), "0.1.0");
    registry
        .install(&package(dir.path(), r#"["editor.write"]"#))
        .unwrap();
    registry.set_enabled("test.sample", true).unwrap();
    let edit = Permission::EditorWrite;
    for protected in [".GIT/hooks/pre-commit", ".vscode/launch.json"] {
        assert!(
            registry
                .workspace_path("test.sample", edit, &roots, &workspace.join(protected))
                .is_err(),
            "{protected}"
        );
    }
    assert!(
        registry
            .workspace_path("test.sample", edit, &roots, &workspace.join("main.rs"))
            .is_ok()
    );
}

/// The plugins in `extensions/` are what the marketplace hands out.
#[test]
fn every_marketplace_plugin_installs() {
    let dir = tempfile::tempdir().unwrap();
    let registry = Registry::new(dir.path(), env!("CARGO_PKG_VERSION"));
    let plugins = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../extensions");
    // Beside the folders there is publishers.json, once someone has submitted a plugin.
    for plugin in fs::read_dir(plugins).unwrap() {
        let plugin = plugin.unwrap().path();
        if !plugin.is_dir() {
            continue;
        }
        let installed = registry.install(&plugin).unwrap();
        assert!(plugin.ends_with(&installed.id), "{}", plugin.display());
        if let Some(main) = &installed.manifest.main {
            assert!(registry.read_asset(&installed.id, main).is_ok());
        }
    }
}
