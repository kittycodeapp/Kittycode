//! Global text search, replace and fuzzy file lookup, built on the ripgrep libraries.

mod files;
mod text;

pub use files::{FileHit, fuzzy_files, list_files};
pub use text::{
    FileMatches, Match, ReplaceSummary, SearchError, SearchOptions, Summary, replace_in_files,
    search,
};
