use std::path::PathBuf;

use purrsmith_git::{BlameLine, Branch, Commit, CommitFile, Git, Status};
use tauri::{State, Window};

use crate::error::CommandResult;
use crate::state::AppState;

/// Hooks only run in trusted workspaces.
fn git(window: &Window, state: &AppState) -> Git {
    let env = state
        .env()
        .iter()
        .map(|(k, v)| (k.clone(), v.clone()))
        .collect();
    Git::new(env, state.is_window_trusted(window.label()))
}

macro_rules! git_command {
    ($name:ident ( $($argument:ident : $type:ty),* ) -> $output:ty, |$git:ident, $repo:ident| $body:expr) => {
        #[tauri::command]
        pub async fn $name(
            window: Window,
            state: State<'_, AppState>,
            repo: PathBuf,
            $($argument: $type),*
        ) -> CommandResult<$output> {
            let $git = git(&window, &state);
            let $repo = repo;
            Ok($body.await?)
        }
    };
}

git_command!(git_root() -> Option<PathBuf>, |git, repo| git.root(&repo));
git_command!(git_init() -> (), |git, repo| git.init(&repo));
git_command!(git_status() -> Status, |git, repo| git.status(&repo));
git_command!(git_stage(paths: Vec<String>) -> (), |git, repo| git.stage(&repo, &paths));
git_command!(git_unstage(paths: Vec<String>) -> (), |git, repo| git.unstage(&repo, &paths));
git_command!(git_discard(paths: Vec<String>) -> (), |git, repo| git.discard(&repo, &paths));
git_command!(git_commit(message: String, amend: bool) -> (), |git, repo| git.commit(&repo, &message, amend));
git_command!(git_show(revision: String, path: String) -> String, |git, repo| git.show(&repo, &revision, &path));
git_command!(git_log(limit: u32, path: Option<String>) -> Vec<Commit>, |git, repo| git.log(&repo, limit, path.as_deref()));
git_command!(git_commit_files(revision: String) -> Vec<CommitFile>, |git, repo| git.commit_files(&repo, &revision));
git_command!(git_branches() -> Vec<Branch>, |git, repo| git.branches(&repo));
git_command!(git_checkout(branch: String, remote: bool) -> (), |git, repo| git.checkout(&repo, &branch, remote));
git_command!(git_create_branch(name: String) -> (), |git, repo| git.create_branch(&repo, &name));
git_command!(git_merge(branch: String) -> String, |git, repo| git.merge(&repo, &branch));
git_command!(git_abort_merge() -> (), |git, repo| git.abort_merge(&repo));
git_command!(git_fetch() -> String, |git, repo| git.fetch(&repo));
git_command!(git_pull() -> String, |git, repo| git.pull(&repo));
git_command!(git_push() -> String, |git, repo| git.push(&repo));
git_command!(git_blame(path: String) -> Vec<BlameLine>, |git, repo| git.blame(&repo, &path));
