use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use serde::Serialize;
use tokio::io::AsyncWriteExt;
use tokio::process::Command;

use crate::parse::{self, BlameLine, Branch, Commit, CommitFile, Status};

#[derive(Debug, thiserror::Error, Serialize)]
#[serde(tag = "kind", content = "message", rename_all = "camelCase")]
pub enum GitError {
    #[error("git could not be started: {0}")]
    Unavailable(String),
    #[error("{0}")]
    Failed(String),
    #[error("{0}")]
    Invalid(String),
    #[error("git did not finish within {0} seconds")]
    Timeout(u64),
}

type Result<T> = std::result::Result<T, GitError>;

const LOCAL: Duration = Duration::from_secs(60);
const NETWORK: Duration = Duration::from_secs(300);

/// A configured way of running git.
#[derive(Debug, Clone)]
pub struct Git {
    program: PathBuf,
    env: Vec<(String, String)>,
    /// Untrusted workspaces run without repository hooks.
    trusted: bool,
}

impl Git {
    pub fn new(env: Vec<(String, String)>, trusted: bool) -> Self {
        Self {
            program: PathBuf::from("git"),
            env,
            trusted,
        }
    }

    fn command(&self, directory: &Path) -> Command {
        let mut command = Command::new(&self.program);
        command
            .current_dir(directory)
            .envs(self.env.iter().map(|(k, v)| (k, v)))
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_EDITOR", "true")
            .env("GIT_PAGER", "cat")
            .env("LC_MESSAGES", "C")
            // A repository's config must not be able to run a program just by being opened.
            .args(["-c", "core.quotepath=false", "-c", "core.fsmonitor=false"])
            .kill_on_drop(true);
        // Without this, every Git call would flash a console window on Windows.
        #[cfg(windows)]
        command.creation_flags(0x0800_0000);
        if !self.trusted {
            // A folder that cannot exist, so that no hook is found.
            command.args([
                "-c",
                if cfg!(windows) {
                    "core.hooksPath=NUL"
                } else {
                    "core.hooksPath=/dev/null"
                },
            ]);
        }
        command
    }

    async fn run_with(
        &self,
        directory: &Path,
        args: &[&str],
        input: Option<&[u8]>,
        limit: Duration,
    ) -> Result<Vec<u8>> {
        let mut command = self.command(directory);
        command
            .args(args)
            .stdin(if input.is_some() {
                Stdio::piped()
            } else {
                Stdio::null()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let mut child = command
            .spawn()
            .map_err(|error| GitError::Unavailable(error.to_string()))?;
        if let (Some(input), Some(mut stdin)) = (input, child.stdin.take()) {
            stdin
                .write_all(input)
                .await
                .map_err(|e| GitError::Failed(e.to_string()))?;
        }
        let output = tokio::time::timeout(limit, child.wait_with_output())
            .await
            .map_err(|_| GitError::Timeout(limit.as_secs()))?
            .map_err(|error| GitError::Failed(error.to_string()))?;
        if output.status.success() {
            return Ok(output.stdout);
        }
        let mut message = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if message.is_empty() {
            message = String::from_utf8_lossy(&output.stdout).trim().to_string();
        }
        Err(GitError::Failed(message))
    }

    async fn run(&self, directory: &Path, args: &[&str]) -> Result<Vec<u8>> {
        self.run_with(directory, args, None, LOCAL).await
    }

    async fn text(&self, directory: &Path, args: &[&str]) -> Result<String> {
        Ok(String::from_utf8_lossy(&self.run(directory, args).await?).into_owned())
    }

    /// Returns the repository root containing `directory`, if any.
    pub async fn root(&self, directory: &Path) -> Result<Option<PathBuf>> {
        match self
            .text(directory, &["rev-parse", "--show-toplevel"])
            .await
        {
            Ok(root) => Ok(Some(PathBuf::from(root.trim_end_matches(['\n', '\r'])))),
            Err(GitError::Failed(_)) => Ok(None),
            Err(error) => Err(error),
        }
    }

    pub async fn init(&self, directory: &Path) -> Result<()> {
        self.run(directory, &["init"]).await.map(drop)
    }

    pub async fn status(&self, repo: &Path) -> Result<Status> {
        let output = self
            .run(
                repo,
                &[
                    "--no-optional-locks",
                    "status",
                    "--porcelain=v2",
                    "--branch",
                    "--untracked-files=all",
                    "-z",
                ],
            )
            .await?;
        let mut status = parse::status(&output);
        status.merging = self
            .run(repo, &["rev-parse", "-q", "--verify", "MERGE_HEAD"])
            .await
            .is_ok();
        Ok(status)
    }

    async fn with_paths(&self, repo: &Path, args: &[&str], paths: &[String]) -> Result<()> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut all: Vec<&str> = vec!["--literal-pathspecs"];
        all.extend_from_slice(args);
        all.push("--");
        all.extend(paths.iter().map(String::as_str));
        self.run(repo, &all).await.map(drop)
    }

    pub async fn stage(&self, repo: &Path, paths: &[String]) -> Result<()> {
        self.with_paths(repo, &["add", "--all"], paths).await
    }

    pub async fn unstage(&self, repo: &Path, paths: &[String]) -> Result<()> {
        let has_head = self
            .run(repo, &["rev-parse", "-q", "--verify", "HEAD"])
            .await
            .is_ok();
        if has_head {
            self.with_paths(repo, &["reset", "-q", "HEAD"], paths).await
        } else {
            self.with_paths(repo, &["rm", "-q", "-r", "--cached"], paths)
                .await
        }
    }

    /// Throws away unstaged changes of tracked files. The UI must confirm this first.
    pub async fn discard(&self, repo: &Path, paths: &[String]) -> Result<()> {
        self.with_paths(repo, &["checkout", "-q"], paths).await
    }

    pub async fn commit(&self, repo: &Path, message: &str, amend: bool) -> Result<()> {
        if message.trim().is_empty() {
            return Err(GitError::Invalid("the commit message is empty".into()));
        }
        let mut args = vec!["commit", "-F", "-"];
        if amend {
            args.push("--amend");
        }
        self.run_with(repo, &args, Some(message.as_bytes()), NETWORK)
            .await
            .map(drop)
    }

    /// Contents of a file at a revision (`HEAD`, a commit, or `""` for the index). Returns an
    /// empty string when the file does not exist there, which is what a diff should show.
    pub async fn show(&self, repo: &Path, revision: &str, path: &str) -> Result<String> {
        check_revision(revision)?;
        let object = format!("{revision}:{path}");
        match self.run(repo, &["show", &object]).await {
            Ok(bytes) => String::from_utf8(bytes)
                .map_err(|_| GitError::Invalid("binary files cannot be compared".into())),
            Err(GitError::Failed(_)) => Ok(String::new()),
            Err(error) => Err(error),
        }
    }

    pub async fn log(&self, repo: &Path, limit: u32, path: Option<&str>) -> Result<Vec<Commit>> {
        let count = format!("-n{limit}");
        let mut args = vec!["log", count.as_str(), parse::LOG_FORMAT];
        if let Some(path) = path {
            args.extend(["--follow", "--", path]);
        }
        match self.run(repo, &args).await {
            Ok(output) => Ok(parse::log(&output)),
            // A repository without commits has no history yet.
            Err(GitError::Failed(message)) if message.contains("does not have any commits") => {
                Ok(Vec::new())
            }
            Err(error) => Err(error),
        }
    }

    /// The files a commit changed, compared with its first parent.
    pub async fn commit_files(&self, repo: &Path, revision: &str) -> Result<Vec<CommitFile>> {
        check_revision(revision)?;
        let output = self
            .run(
                repo,
                &[
                    "show",
                    "--name-status",
                    "--diff-merges=first-parent",
                    "-M",
                    "-z",
                    "--format=",
                    revision,
                ],
            )
            .await?;
        Ok(parse::name_status(&output))
    }

    pub async fn branches(&self, repo: &Path) -> Result<Vec<Branch>> {
        let output = self
            .run(repo, &["branch", "--all", parse::BRANCH_FORMAT])
            .await?;
        Ok(parse::branches(&output))
    }

    pub async fn checkout(&self, repo: &Path, branch: &str, remote: bool) -> Result<()> {
        self.check_branch(repo, branch).await?;
        let mut args = vec!["switch"];
        if remote {
            args.push("--track");
        }
        args.push(branch);
        self.run(repo, &args).await.map(drop)
    }

    pub async fn create_branch(&self, repo: &Path, name: &str) -> Result<()> {
        self.check_branch(repo, name).await?;
        self.run(repo, &["switch", "-c", name]).await.map(drop)
    }

    pub async fn merge(&self, repo: &Path, branch: &str) -> Result<String> {
        self.check_branch(repo, branch).await?;
        self.text(repo, &["merge", "--no-edit", branch]).await
    }

    pub async fn abort_merge(&self, repo: &Path) -> Result<()> {
        self.run(repo, &["merge", "--abort"]).await.map(drop)
    }

    async fn check_branch(&self, repo: &Path, name: &str) -> Result<()> {
        if name.starts_with('-')
            || self
                .run(repo, &["check-ref-format", "--branch", name])
                .await
                .is_err()
        {
            return Err(GitError::Invalid(format!(
                "'{name}' is not a valid branch name"
            )));
        }
        Ok(())
    }

    async fn network(&self, repo: &Path, args: &[&str]) -> Result<String> {
        let output = self.run_with(repo, args, None, NETWORK).await?;
        Ok(String::from_utf8_lossy(&output).into_owned())
    }

    pub async fn fetch(&self, repo: &Path) -> Result<String> {
        self.network(repo, &["fetch", "--all", "--prune"]).await
    }

    pub async fn pull(&self, repo: &Path) -> Result<String> {
        self.network(repo, &["pull", "--no-rebase", "--no-edit"])
            .await
    }

    /// Pushes the current branch, setting the upstream on first push.
    pub async fn push(&self, repo: &Path) -> Result<String> {
        let status = self.status(repo).await?;
        let branch = status
            .branch
            .ok_or_else(|| GitError::Invalid("cannot push a detached HEAD".into()))?;
        if status.upstream.is_some() {
            return self.network(repo, &["push"]).await;
        }
        let remotes = self.text(repo, &["remote"]).await?;
        let remote = remotes
            .lines()
            .find(|name| *name == "origin")
            .or_else(|| remotes.lines().next())
            .ok_or_else(|| GitError::Invalid("no remote is configured".into()))?;
        self.network(repo, &["push", "--set-upstream", remote, &branch])
            .await
    }

    pub async fn blame(&self, repo: &Path, path: &str) -> Result<Vec<BlameLine>> {
        let output = self
            .run(repo, &["blame", "--porcelain", "--", path])
            .await?;
        Ok(parse::blame(&output))
    }
}

fn check_revision(revision: &str) -> Result<()> {
    let valid = revision.is_empty()
        || revision == "HEAD"
        || (revision.len() >= 4 && revision.bytes().all(|b| b.is_ascii_hexdigit()));
    if valid {
        Ok(())
    } else {
        Err(GitError::Invalid(format!("unknown revision '{revision}'")))
    }
}
