//! End-to-end git workflow against real temporary repositories and a local bare remote.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use purrsmith_git::{Git, GitError};

fn git(directory: &Path, args: &[&str]) {
    let status = Command::new("git")
        .current_dir(directory)
        .args(args)
        .status()
        .unwrap();
    assert!(status.success(), "git {args:?}");
}

fn identify(directory: &Path) {
    git(directory, &["config", "user.name", "Test"]);
    git(directory, &["config", "user.email", "test@example.invalid"]);
    git(directory, &["config", "commit.gpgsign", "false"]);
    // Git for Windows would otherwise change the line endings the tests compare.
    git(directory, &["config", "core.autocrlf", "false"]);
}

fn setup() -> (tempfile::TempDir, PathBuf, PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let remote = dir.path().join("remote.git");
    let work = dir.path().join("work");
    git(
        dir.path(),
        &[
            "init",
            "-q",
            "--bare",
            "-b",
            "main",
            remote.to_str().unwrap(),
        ],
    );
    git(
        dir.path(),
        &["init", "-q", "-b", "main", work.to_str().unwrap()],
    );
    identify(&work);
    git(
        &work,
        &["remote", "add", "origin", remote.to_str().unwrap()],
    );
    (dir, work, remote)
}

#[tokio::test]
async fn stage_commit_branch_merge_conflict_push_and_pull() {
    let (dir, work, remote) = setup();
    let repo = Git::new(Vec::new(), true);
    let paths = |p: &str| vec![p.to_string()];

    fs::write(work.join("a.txt"), "one\n").unwrap();
    assert!(repo.status(&work).await.unwrap().entries[0].untracked);
    assert!(repo.log(&work, 10, None).await.unwrap().is_empty());

    // Unstaging works before the first commit exists.
    repo.stage(&work, &paths("a.txt")).await.unwrap();
    assert_eq!(repo.status(&work).await.unwrap().entries[0].index, 'A');
    repo.unstage(&work, &paths("a.txt")).await.unwrap();
    assert!(repo.status(&work).await.unwrap().entries[0].untracked);
    repo.stage(&work, &paths("a.txt")).await.unwrap();
    assert!(matches!(
        repo.commit(&work, "  ", false).await,
        Err(GitError::Invalid(_))
    ));
    repo.commit(&work, "first", false).await.unwrap();
    let first = repo.log(&work, 1, None).await.unwrap().remove(0);
    let files = repo.commit_files(&work, &first.hash).await.unwrap();
    assert!(!files.is_empty() && files.iter().all(|file| file.status == 'A'));

    repo.push(&work).await.unwrap();
    let status = repo.status(&work).await.unwrap();
    assert_eq!(status.upstream.as_deref(), Some("origin/main"));

    repo.create_branch(&work, "feature").await.unwrap();
    fs::write(work.join("a.txt"), "feature\n").unwrap();
    repo.stage(&work, &paths("a.txt")).await.unwrap();
    repo.commit(&work, "feature change", false).await.unwrap();
    repo.checkout(&work, "main", false).await.unwrap();
    fs::write(work.join("a.txt"), "main\n").unwrap();
    assert_eq!(repo.show(&work, "HEAD", "a.txt").await.unwrap(), "one\n");
    repo.stage(&work, &paths("a.txt")).await.unwrap();
    repo.commit(&work, "main change", false).await.unwrap();

    assert!(repo.merge(&work, "feature").await.is_err());
    let status = repo.status(&work).await.unwrap();
    assert!(status.merging);
    assert!(status.entries.iter().any(|e| e.conflicted));
    repo.abort_merge(&work).await.unwrap();

    let branches = repo.branches(&work).await.unwrap();
    assert!(branches.iter().any(|b| b.name == "main" && b.current));
    assert!(branches.iter().any(|b| b.name == "origin/main" && b.remote));

    let blame = repo.blame(&work, "a.txt").await.unwrap();
    assert_eq!(blame[0].summary, "main change");
    assert_eq!(repo.log(&work, 10, Some("a.txt")).await.unwrap().len(), 2);

    // A second clone pushes; we pull it.
    repo.push(&work).await.unwrap();
    let other = dir.path().join("other");
    git(
        dir.path(),
        &[
            "clone",
            "-q",
            remote.to_str().unwrap(),
            other.to_str().unwrap(),
        ],
    );
    identify(&other);
    fs::write(other.join("b.txt"), "from other\n").unwrap();
    git(&other, &["add", "b.txt"]);
    git(&other, &["commit", "-qm", "other"]);
    git(&other, &["push", "-q"]);
    repo.fetch(&work).await.unwrap();
    assert_eq!(repo.status(&work).await.unwrap().behind, 1);
    repo.pull(&work).await.unwrap();
    assert!(work.join("b.txt").exists());

    fs::write(work.join("b.txt"), "local edit\n").unwrap();
    repo.discard(&work, &paths("b.txt")).await.unwrap();
    assert_eq!(
        fs::read_to_string(work.join("b.txt")).unwrap(),
        "from other\n"
    );
}

#[tokio::test]
async fn rejects_option_like_branch_names_and_reports_non_repositories() {
    let dir = tempfile::tempdir().unwrap();
    let repo = Git::new(Vec::new(), true);
    assert_eq!(repo.root(dir.path()).await.unwrap(), None);
    let (_keep, work, _) = setup();
    for name in ["-D", "--force", "a..b"] {
        assert!(matches!(
            repo.create_branch(&work, name).await,
            Err(GitError::Invalid(_))
        ));
    }
    assert!(repo.show(&work, "--output=/tmp/x", "a").await.is_err());
}

#[cfg(unix)]
#[tokio::test]
async fn untrusted_repositories_do_not_run_hooks() {
    use std::os::unix::fs::PermissionsExt;
    let (dir, work, _) = setup();
    let marker = dir.path().join("hook-ran");
    let hook = work.join(".git/hooks/pre-commit");
    fs::create_dir_all(hook.parent().unwrap()).unwrap();
    fs::write(&hook, format!("#!/bin/sh\ntouch '{}'\n", marker.display())).unwrap();
    fs::set_permissions(&hook, fs::Permissions::from_mode(0o755)).unwrap();
    fs::write(work.join("a"), "a").unwrap();

    let untrusted = Git::new(Vec::new(), false);
    untrusted.stage(&work, &["a".into()]).await.unwrap();
    untrusted.commit(&work, "no hooks", false).await.unwrap();
    assert!(!marker.exists());
}
