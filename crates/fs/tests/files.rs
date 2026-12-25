use std::fs;
use std::path::PathBuf;
use std::sync::mpsc;
use std::time::Duration;

use kittycode_fs::*;

#[test]
fn saving_preserves_bom_crlf_and_permissions() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("script.sh");
    fs::write(&path, b"\xEF\xBB\xBFone\r\ntwo\r\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755)).unwrap();
    }

    let file = read_text(&path).unwrap();
    assert!(file.bom);
    assert_eq!(file.eol, Eol::Crlf);
    assert_eq!(file.content, "one\r\ntwo\r\n");

    write_text(&path, "three\r\n", file.bom, Some(&file.stamp)).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"\xEF\xBB\xBFthree\r\n");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o755
        );
    }
    assert_eq!(
        fs::read_dir(dir.path()).unwrap().count(),
        1,
        "no temporary file left behind"
    );
}

#[test]
fn refuses_to_overwrite_external_changes() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("a.txt");
    fs::write(&path, "original").unwrap();
    let file = read_text(&path).unwrap();
    fs::write(&path, "changed by someone else").unwrap();

    let error = write_text(&path, "mine", false, Some(&file.stamp)).unwrap_err();
    assert!(matches!(error, FsError::Conflict));
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "changed by someone else"
    );
}

#[test]
fn binary_and_invalid_utf8_are_not_opened() {
    let dir = tempfile::tempdir().unwrap();
    for (name, bytes) in [("zero-byte", &b"a\0b"[..]), ("latin1", &b"caf\xE9"[..])] {
        let path = dir.path().join(name);
        fs::write(&path, bytes).unwrap();
        assert!(matches!(read_text(&path), Err(FsError::Binary)), "{name}");
    }
}

#[cfg(unix)]
#[test]
fn saving_through_a_symlink_keeps_the_link() {
    let dir = tempfile::tempdir().unwrap();
    let target = dir.path().join("target.txt");
    let link = dir.path().join("link.txt");
    fs::write(&target, "a").unwrap();
    std::os::unix::fs::symlink(&target, &link).unwrap();

    write_text(&link, "b", false, None).unwrap();
    assert!(
        fs::symlink_metadata(&link)
            .unwrap()
            .file_type()
            .is_symlink()
    );
    assert_eq!(fs::read_to_string(&target).unwrap(), "b");
}

#[test]
fn create_rename_and_copy_never_overwrite() {
    let dir = tempfile::tempdir().unwrap();
    let a = dir.path().join("a.txt");
    let b = dir.path().join("b.txt");
    create_file(&a).unwrap();
    create_file(&b).unwrap();
    assert!(matches!(create_file(&a), Err(FsError::AlreadyExists(_))));
    assert!(matches!(rename(&a, &b), Err(FsError::AlreadyExists(_))));
    assert!(matches!(copy(&a, &b), Err(FsError::AlreadyExists(_))));
    assert_eq!(unique_sibling(&a), dir.path().join("a copy.txt"));

    let folder = dir.path().join("folder");
    create_dir(&folder).unwrap();
    assert!(matches!(
        copy(&folder, &folder.join("inner")),
        Err(FsError::Invalid(_))
    ));
    fs::write(folder.join("x"), "x").unwrap();
    let copied = dir.path().join("copied");
    copy(&folder, &copied).unwrap();
    assert_eq!(fs::read_to_string(copied.join("x")).unwrap(), "x");
}

#[test]
fn listing_sorts_folders_first_and_marks_ignored() {
    let dir = tempfile::tempdir().unwrap();
    fs::write(dir.path().join(".gitignore"), "dist/\n*.log\n").unwrap();
    fs::create_dir(dir.path().join("dist")).unwrap();
    fs::create_dir(dir.path().join(".git")).unwrap();
    fs::create_dir(dir.path().join("src")).unwrap();
    fs::write(dir.path().join("b.log"), "").unwrap();
    fs::write(dir.path().join("A.rs"), "").unwrap();

    let entries = list_dir(dir.path()).unwrap();
    let names: Vec<_> = entries
        .iter()
        .map(|e| (e.name.as_str(), e.ignored))
        .collect();
    assert_eq!(
        names,
        [
            ("dist", true),
            ("src", false),
            (".gitignore", false),
            ("A.rs", false),
            ("b.log", true)
        ]
    );
}

#[test]
fn watcher_reports_changes_but_not_noise() {
    let dir = tempfile::tempdir().unwrap();
    let root: PathBuf = fs::canonicalize(dir.path()).unwrap();
    fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
    fs::create_dir(root.join("src")).unwrap();

    let (sender, receiver) = mpsc::channel();
    let _watcher = WorkspaceWatcher::new(std::slice::from_ref(&root), move |paths| {
        let _ = sender.send(paths);
    })
    .unwrap();

    fs::write(root.join("node_modules/pkg/index.js"), "noise").unwrap();
    fs::write(root.join("src/main.rs"), "fn main() {}").unwrap();

    let mut seen = Vec::new();
    while let Ok(batch) = receiver.recv_timeout(Duration::from_secs(2)) {
        seen.extend(batch);
    }
    assert!(seen.contains(&root.join("src/main.rs")), "{seen:?}");
    assert!(
        !seen
            .iter()
            .any(|p| p.starts_with(root.join("node_modules"))),
        "{seen:?}"
    );
}
