use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use globset::{Glob, GlobSet, GlobSetBuilder};
use grep_matcher::{LineTerminator, Matcher};
use grep_regex::{RegexMatcher, RegexMatcherBuilder};
use grep_searcher::sinks::UTF8;
use grep_searcher::{BinaryDetection, SearcherBuilder};
use ignore::WalkBuilder;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub regex: bool,
    /// Glob patterns of files to include; empty means all.
    pub include: Vec<String>,
    pub exclude: Vec<String>,
    pub max_results: Option<usize>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Match {
    /// 1-based line number.
    pub line: u64,
    /// 1-based columns in UTF-16 code units, which is what the editor uses.
    pub column: u32,
    pub end_column: u32,
    /// The line, trimmed to a window around the match.
    pub preview: String,
    /// UTF-16 offsets of the match inside `preview`.
    pub preview_start: u32,
    pub preview_end: u32,
}

#[derive(Debug, Clone, Serialize)]
pub struct FileMatches {
    pub path: String,
    pub matches: Vec<Match>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct Summary {
    pub files: usize,
    pub matches: usize,
    pub truncated: bool,
    /// Files that could not be read as UTF-8 text.
    pub skipped: usize,
}

#[derive(Debug, Default, Serialize)]
pub struct ReplaceSummary {
    pub files: usize,
    pub replacements: usize,
}

#[derive(Debug, thiserror::Error)]
pub enum SearchError {
    #[error("invalid search pattern: {0}")]
    Pattern(String),
    #[error("invalid glob: {0}")]
    Glob(#[from] globset::Error),
    #[error("{0}")]
    File(#[from] kittycode_fs::FsError),
}

const DEFAULT_MAX_RESULTS: usize = 5_000;
const PREVIEW_CONTEXT: usize = 80;
const MAX_FILE_SIZE: u64 = 4 * 1024 * 1024;

/// The one pattern that both search and replace use, so they always agree on what matches.
fn pattern(query: &str, options: &SearchOptions) -> String {
    let body = if options.regex {
        query.to_string()
    } else {
        regex::escape(query)
    };
    if options.whole_word {
        format!(r"\b(?:{body})\b")
    } else {
        body
    }
}

fn matcher(query: &str, options: &SearchOptions) -> Result<RegexMatcher, SearchError> {
    RegexMatcherBuilder::new()
        .case_insensitive(!options.case_sensitive)
        .crlf(true)
        .build(&pattern(query, options))
        .map_err(|error| SearchError::Pattern(error.to_string()))
}

fn glob_set(patterns: &[String]) -> Result<Option<GlobSet>, SearchError> {
    let mut builder = GlobSetBuilder::new();
    let mut any = false;
    for raw in patterns.iter().map(|p| p.trim()).filter(|p| !p.is_empty()) {
        // "src" and "*.rs" should both behave the way people expect from an IDE.
        let anchored = raw.trim_end_matches('/');
        for variant in [
            format!("**/{anchored}"),
            format!("**/{anchored}/**"),
            anchored.to_string(),
        ] {
            builder.add(Glob::new(&variant)?);
        }
        any = true;
    }
    Ok(if any { Some(builder.build()?) } else { None })
}

fn utf16_len(text: &str) -> u32 {
    text.encode_utf16().count() as u32
}

fn char_boundary_back(line: &str, mut index: usize) -> usize {
    while !line.is_char_boundary(index) {
        index -= 1;
    }
    index
}

fn char_boundary_forward(line: &str, mut index: usize) -> usize {
    while !line.is_char_boundary(index) {
        index += 1;
    }
    index
}

fn make_match(line_number: u64, line: &str, start: usize, end: usize) -> Match {
    let from = char_boundary_back(line, start.saturating_sub(PREVIEW_CONTEXT));
    let to = char_boundary_forward(line, (end + PREVIEW_CONTEXT).min(line.len()));
    let column = utf16_len(&line[..start]) + 1;
    let preview_start = utf16_len(&line[from..start]);
    let length = utf16_len(&line[start..end]);
    Match {
        line: line_number,
        column,
        end_column: column + length,
        preview: line[from..to].to_string(),
        preview_start,
        preview_end: preview_start + length,
    }
}

fn walk(root: &Path) -> impl Iterator<Item = PathBuf> {
    WalkBuilder::new(root)
        .hidden(false)
        .require_git(false)
        .filter_entry(|entry| entry.file_name() != ".git")
        .sort_by_file_path(Path::cmp)
        .build()
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_some_and(|kind| kind.is_file()))
        .map(ignore::DirEntry::into_path)
}

/// Searches all `roots`, reporting one batch per matching file.
pub fn search(
    roots: &[PathBuf],
    query: &str,
    options: &SearchOptions,
    cancel: &AtomicBool,
    mut on_file: impl FnMut(FileMatches),
) -> Result<Summary, SearchError> {
    let mut summary = Summary::default();
    if query.is_empty() {
        return Ok(summary);
    }
    let matcher = matcher(query, options)?;
    let include = glob_set(&options.include)?;
    let exclude = glob_set(&options.exclude)?;
    let limit = options.max_results.unwrap_or(DEFAULT_MAX_RESULTS);
    let mut searcher = SearcherBuilder::new()
        .binary_detection(BinaryDetection::quit(0))
        // Must agree with the matcher's CRLF handling.
        .line_terminator(LineTerminator::crlf())
        .line_number(true)
        .build();

    'roots: for root in roots {
        for path in walk(root) {
            if cancel.load(Ordering::Relaxed) || summary.truncated {
                break 'roots;
            }
            let relative = path.strip_prefix(root).unwrap_or(&path);
            if include.as_ref().is_some_and(|set| !set.is_match(relative))
                || exclude.as_ref().is_some_and(|set| set.is_match(relative))
                || path.metadata().is_ok_and(|m| m.len() > MAX_FILE_SIZE)
            {
                continue;
            }
            let mut matches = Vec::new();
            let searched = searcher.search_path(
                &matcher,
                &path,
                UTF8(|line_number, line| {
                    let line = line.trim_end_matches(['\n', '\r']);
                    matcher.find_iter(line.as_bytes(), |found| {
                        if found.start() == found.end() {
                            return true;
                        }
                        if summary.matches >= limit {
                            summary.truncated = true;
                            return false;
                        }
                        summary.matches += 1;
                        matches.push(make_match(line_number, line, found.start(), found.end()));
                        true
                    })?;
                    Ok(!summary.truncated)
                }),
            );
            // Unreadable or non-UTF-8 files are skipped rather than failing the whole search.
            if searched.is_err() {
                summary.skipped += 1;
            }
            if !matches.is_empty() {
                summary.files += 1;
                on_file(FileMatches {
                    path: path.to_string_lossy().into_owned(),
                    matches,
                });
            }
        }
    }
    Ok(summary)
}

/// Replaces every match in `files`. Files are rewritten atomically; CRLF and BOM survive.
/// In regex mode the replacement may refer to captures as `$1` or `${name}`.
pub fn replace_in_files(
    files: &[PathBuf],
    query: &str,
    options: &SearchOptions,
    replacement: &str,
) -> Result<ReplaceSummary, SearchError> {
    let mut summary = ReplaceSummary::default();
    if query.is_empty() {
        return Ok(summary);
    }
    let regex = regex::RegexBuilder::new(&pattern(query, options))
        .case_insensitive(!options.case_sensitive)
        .multi_line(true)
        .crlf(true)
        .build()
        .map_err(|error| SearchError::Pattern(error.to_string()))?;

    for path in files {
        let file = kittycode_fs::read_text(path)?;
        let count = regex
            .find_iter(&file.content)
            .filter(|m| !m.is_empty())
            .count();
        if count == 0 {
            continue;
        }
        let replaced = if options.regex {
            regex.replace_all(&file.content, replacement)
        } else {
            regex.replace_all(&file.content, regex::NoExpand(replacement))
        };
        kittycode_fs::write_text(path, &replaced, file.bom, Some(&file.stamp))?;
        summary.files += 1;
        summary.replacements += count;
    }
    Ok(summary)
}
