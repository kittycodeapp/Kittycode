use std::collections::HashMap;

use serde::Serialize;

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    /// Branch name, or `None` when HEAD is detached.
    pub branch: Option<String>,
    pub head: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub entries: Vec<StatusEntry>,
    /// True while a merge is waiting to be committed.
    pub merging: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct StatusEntry {
    /// Path relative to the repository root.
    pub path: String,
    pub original_path: Option<String>,
    /// Status letter of the staged change, `.` when unchanged.
    pub index: char,
    pub worktree: char,
    pub conflicted: bool,
    pub untracked: bool,
}

/// A file touched by a commit.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CommitFile {
    /// Status letter: `A`, `M`, `D`, `R`, `C` or `T`.
    pub status: char,
    pub path: String,
    /// The previous name of a renamed or copied file.
    pub original_path: Option<String>,
}

/// Parses `git show --name-status -z --format=`.
pub(crate) fn name_status(output: &[u8]) -> Vec<CommitFile> {
    let text = String::from_utf8_lossy(output);
    let mut fields = text.split('\0').filter(|field| !field.is_empty());
    let mut files = Vec::new();
    while let Some(status) = fields.next() {
        let Some(status) = status.trim().chars().next() else {
            continue;
        };
        let Some(first) = fields.next() else { break };
        let (path, original_path) = if matches!(status, 'R' | 'C') {
            let Some(second) = fields.next() else { break };
            (second.to_string(), Some(first.to_string()))
        } else {
            (first.to_string(), None)
        };
        files.push(CommitFile {
            status,
            path,
            original_path,
        });
    }
    files
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Commit {
    pub hash: String,
    pub short_hash: String,
    pub author: String,
    pub email: String,
    /// Seconds since the Unix epoch.
    pub time: i64,
    pub subject: String,
    pub parents: Vec<String>,
    pub refs: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    pub name: String,
    pub current: bool,
    pub remote: bool,
    pub upstream: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub line: u32,
    pub short_hash: String,
    pub author: String,
    pub time: i64,
    pub summary: String,
    pub uncommitted: bool,
}

/// Parses `git status --porcelain=v2 --branch -z`.
pub(crate) fn status(output: &[u8]) -> Status {
    let mut status = Status::default();
    let mut records = output
        .split(|byte| *byte == 0)
        .filter(|record| !record.is_empty());
    while let Some(record) = records.next() {
        let record = String::from_utf8_lossy(record);
        let mut chars = record.chars();
        match chars.next() {
            Some('#') => header(&mut status, &record),
            Some('1') => {
                if let Some(entry) = changed(&record, 9, None) {
                    status.entries.push(entry);
                }
            }
            Some('2') => {
                let original = records
                    .next()
                    .map(|r| String::from_utf8_lossy(r).into_owned());
                if let Some(entry) = changed(&record, 10, original) {
                    status.entries.push(entry);
                }
            }
            Some('u') => {
                if let Some(mut entry) = changed(&record, 11, None) {
                    entry.conflicted = true;
                    status.entries.push(entry);
                }
            }
            Some('?') => status.entries.push(StatusEntry {
                path: record[2..].to_string(),
                original_path: None,
                index: '.',
                worktree: '?',
                conflicted: false,
                untracked: true,
            }),
            _ => {}
        }
    }
    status
}

fn header(status: &mut Status, record: &str) {
    let mut parts = record.splitn(3, ' ').skip(1);
    let (Some(key), Some(value)) = (parts.next(), parts.next()) else {
        return;
    };
    match key {
        "branch.head" if value != "(detached)" => status.branch = Some(value.to_string()),
        "branch.oid" if value != "(initial)" => status.head = Some(value.to_string()),
        "branch.upstream" => status.upstream = Some(value.to_string()),
        "branch.ab" => {
            for part in value.split(' ') {
                if let Some(ahead) = part.strip_prefix('+') {
                    status.ahead = ahead.parse().unwrap_or_default();
                } else if let Some(behind) = part.strip_prefix('-') {
                    status.behind = behind.parse().unwrap_or_default();
                }
            }
        }
        _ => {}
    }
}

/// `fields` is the number of space separated fields; the path is last and may contain spaces.
fn changed(record: &str, fields: usize, original_path: Option<String>) -> Option<StatusEntry> {
    let parts: Vec<&str> = record.splitn(fields, ' ').collect();
    if parts.len() != fields {
        return None;
    }
    let mut xy = parts[1].chars();
    Some(StatusEntry {
        path: parts[fields - 1].to_string(),
        original_path,
        index: xy.next()?,
        worktree: xy.next()?,
        conflicted: false,
        untracked: false,
    })
}

pub(crate) const LOG_FORMAT: &str =
    "--pretty=format:%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s%x1f%P%x1f%D%x1e";

pub(crate) fn log(output: &[u8]) -> Vec<Commit> {
    String::from_utf8_lossy(output)
        .split('\u{1e}')
        .filter_map(|record| {
            let fields: Vec<&str> = record.trim_start_matches('\n').split('\u{1f}').collect();
            let [hash, short, author, email, time, subject, parents, refs] = fields[..] else {
                return None;
            };
            Some(Commit {
                hash: hash.into(),
                short_hash: short.into(),
                author: author.into(),
                email: email.into(),
                time: time.parse().unwrap_or_default(),
                subject: subject.into(),
                parents: parents.split_whitespace().map(str::to_string).collect(),
                refs: refs.into(),
            })
        })
        .collect()
}

pub(crate) const BRANCH_FORMAT: &str = "--format=%(HEAD)%09%(refname)%09%(upstream:short)";

pub(crate) fn branches(output: &[u8]) -> Vec<Branch> {
    String::from_utf8_lossy(output)
        .lines()
        .filter_map(|line| {
            let mut fields = line.split('\t');
            let head = fields.next()?;
            let reference = fields.next()?;
            let upstream = fields.next().filter(|u| !u.is_empty()).map(str::to_string);
            let (name, remote) = if let Some(name) = reference.strip_prefix("refs/heads/") {
                (name, false)
            } else {
                (reference.strip_prefix("refs/remotes/")?, true)
            };
            if remote && name.ends_with("/HEAD") {
                return None;
            }
            Some(Branch {
                name: name.into(),
                current: head == "*",
                remote,
                upstream,
            })
        })
        .collect()
}

/// Parses `git blame --porcelain`.
pub(crate) fn blame(output: &[u8]) -> Vec<BlameLine> {
    #[derive(Default, Clone)]
    struct Info {
        author: String,
        time: i64,
        summary: String,
    }
    let text = String::from_utf8_lossy(output);
    let mut commits: HashMap<String, Info> = HashMap::new();
    let mut lines = Vec::new();
    let mut hash = String::new();
    let mut number = 0;
    for line in text.lines() {
        if line.starts_with('\t') {
            let info = commits.get(&hash).cloned().unwrap_or_default();
            lines.push(BlameLine {
                line: number,
                short_hash: hash.chars().take(8).collect(),
                uncommitted: hash.bytes().all(|b| b == b'0'),
                author: info.author,
                time: info.time,
                summary: info.summary,
            });
            continue;
        }
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key.len() >= 40 && key.bytes().all(|b| b.is_ascii_hexdigit()) {
            hash = key.to_string();
            number = value
                .split(' ')
                .nth(1)
                .and_then(|v| v.parse().ok())
                .unwrap_or_default();
            commits.entry(hash.clone()).or_default();
            continue;
        }
        let info = commits.entry(hash.clone()).or_default();
        match key {
            "author" => info.author = value.to_string(),
            "author-time" => info.time = value.parse().unwrap_or_default(),
            "summary" => info.summary = value.to_string(),
            _ => {}
        }
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_status_with_renames_conflicts_and_spaces() {
        let output = b"# branch.oid abc\0# branch.head main\0# branch.upstream origin/main\0\
# branch.ab +2 -1\0\
1 .M N... 100644 100644 100644 a b my file.txt\0\
2 R. N... 100644 100644 100644 a b R100 new name\0old name\0\
u UU N... 100644 100644 100644 100644 a b c both.txt\0\
? untracked.txt\0";
        let status = status(output);
        assert_eq!(status.branch.as_deref(), Some("main"));
        assert_eq!((status.ahead, status.behind), (2, 1));
        assert_eq!(status.entries[0].path, "my file.txt");
        assert_eq!(status.entries[0].worktree, 'M');
        assert_eq!(status.entries[1].path, "new name");
        assert_eq!(status.entries[1].original_path.as_deref(), Some("old name"));
        assert!(status.entries[2].conflicted);
        assert!(status.entries[3].untracked);
    }
}
