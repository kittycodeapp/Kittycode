use std::path::{Path, PathBuf};

use fuzzy_matcher::FuzzyMatcher;
use fuzzy_matcher::skim::SkimMatcherV2;
use ignore::WalkBuilder;
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct FileHit {
    pub path: String,
    /// Path relative to its workspace root, which is what is matched and shown.
    pub relative: String,
    pub score: i64,
    /// Character indices into `relative` that matched the query.
    pub indices: Vec<usize>,
}

/// Lists all non-ignored files below `roots` as `(absolute, relative)` pairs.
pub fn list_files(roots: &[PathBuf], limit: usize) -> Vec<(String, String)> {
    let mut files = Vec::new();
    for root in roots {
        let prefix = if roots.len() > 1 {
            root.file_name()
                .map(|name| format!("{}/", name.to_string_lossy()))
        } else {
            None
        }
        .unwrap_or_default();
        let walker = WalkBuilder::new(root)
            .hidden(false)
            .require_git(false)
            .filter_entry(|entry| entry.file_name() != ".git")
            .sort_by_file_path(Path::cmp)
            .build();
        for entry in walker.filter_map(Result::ok) {
            if files.len() >= limit {
                return files;
            }
            if !entry.file_type().is_some_and(|kind| kind.is_file()) {
                continue;
            }
            let path = entry.path();
            let relative = path
                .strip_prefix(root)
                .unwrap_or(path)
                .to_string_lossy()
                .into_owned();
            files.push((
                path.to_string_lossy().into_owned(),
                format!("{prefix}{relative}"),
            ));
        }
    }
    files
}

/// Ranks `files` against `query`. File-name matches beat matches that only hit folders.
pub fn fuzzy_files(files: &[(String, String)], query: &str, limit: usize) -> Vec<FileHit> {
    let matcher = SkimMatcherV2::default().smart_case();
    let query: String = query.chars().filter(|c| !c.is_whitespace()).collect();
    if query.is_empty() {
        return files
            .iter()
            .take(limit)
            .map(|(path, relative)| FileHit {
                path: path.clone(),
                relative: relative.clone(),
                score: 0,
                indices: Vec::new(),
            })
            .collect();
    }
    let mut hits: Vec<FileHit> = files
        .iter()
        .filter_map(|(path, relative)| {
            let (score, indices) = matcher.fuzzy_indices(relative, &query)?;
            let name_start = relative.rfind('/').map_or(0, |slash| slash + 1);
            let name = &relative[name_start..];
            let bonus = matcher
                .fuzzy_match(name, &query)
                .map_or(0, |name_score| name_score * 2);
            Some(FileHit {
                path: path.clone(),
                relative: relative.clone(),
                score: score + bonus,
                indices,
            })
        })
        .collect();
    hits.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.relative.len().cmp(&b.relative.len()))
    });
    hits.truncate(limit);
    hits
}
