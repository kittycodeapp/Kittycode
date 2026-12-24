//! Git integration through the `git` command line tool.
//!
//! Using the user's own `git` keeps SSH keys, credential helpers and signing working. Commands
//! never prompt: authentication problems surface as errors instead of hanging the IDE.

mod parse;
mod repo;

pub use parse::{BlameLine, Branch, Commit, CommitFile, Status, StatusEntry};
pub use repo::{Git, GitError};
