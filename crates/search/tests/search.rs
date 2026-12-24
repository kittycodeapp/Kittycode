use std::fs;
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;

use purrsmith_search::*;

fn workspace() -> (tempfile::TempDir, Vec<PathBuf>) {
    let dir = tempfile::tempdir().unwrap();
    fs::create_dir_all(dir.path().join("src")).unwrap();
    fs::create_dir_all(dir.path().join("build")).unwrap();
    fs::write(dir.path().join(".gitignore"), "build/\n").unwrap();
    fs::write(
        dir.path().join("src/main.rs"),
        "let cat = 1;\r\nlet catalog = cat;\r\n",
    )
    .unwrap();
    fs::write(dir.path().join("src/emoji.md"), "🐈 Cat\n").unwrap();
    fs::write(dir.path().join("build/out.txt"), "cat").unwrap();
    fs::write(dir.path().join("image.bin"), b"cat\0cat").unwrap();
    let roots = vec![dir.path().to_path_buf()];
    (dir, roots)
}

fn run(roots: &[PathBuf], query: &str, options: SearchOptions) -> (Summary, Vec<FileMatches>) {
    let mut files = Vec::new();
    let summary = search(roots, query, &options, &AtomicBool::new(false), |file| {
        files.push(file)
    })
    .unwrap();
    (summary, files)
}

#[test]
fn respects_ignore_files_binaries_and_case() {
    let (_dir, roots) = workspace();
    let (summary, files) = run(&roots, "cat", SearchOptions::default());
    assert_eq!(summary.files, 2);
    assert_eq!(summary.matches, 4);
    assert!(
        files
            .iter()
            .all(|f| !f.path.contains("build") && !f.path.ends_with(".bin"))
    );

    let sensitive = SearchOptions {
        case_sensitive: true,
        ..Default::default()
    };
    assert_eq!(run(&roots, "cat", sensitive).0.matches, 3);
    let word = SearchOptions {
        whole_word: true,
        ..Default::default()
    };
    assert_eq!(run(&roots, "cat", word).0.matches, 3);
}

#[test]
fn columns_are_utf16_units() {
    let (_dir, roots) = workspace();
    let include = SearchOptions {
        include: vec!["*.md".into()],
        ..Default::default()
    };
    let (_, files) = run(&roots, "cat", include);
    let found = &files[0].matches[0];
    // The cat emoji is two UTF-16 units, followed by a space.
    assert_eq!((found.column, found.end_column), (4, 7));
    assert_eq!((found.preview_start, found.preview_end), (3, 6));
}

#[test]
fn limits_and_reports_truncation() {
    let (_dir, roots) = workspace();
    let limited = SearchOptions {
        max_results: Some(2),
        ..Default::default()
    };
    let (summary, _) = run(&roots, "cat", limited);
    assert_eq!(summary.matches, 2);
    assert!(summary.truncated);
}

#[test]
fn replace_keeps_crlf_and_expands_captures_only_in_regex_mode() {
    let (dir, _) = workspace();
    let path = dir.path().join("src/main.rs");
    let regex = SearchOptions {
        regex: true,
        ..Default::default()
    };
    let summary = replace_in_files(
        std::slice::from_ref(&path),
        r"let (\w+) =",
        &regex,
        "const $1 =",
    )
    .unwrap();
    assert_eq!(summary.replacements, 2);
    assert_eq!(
        fs::read_to_string(&path).unwrap(),
        "const cat = 1;\r\nconst catalog = cat;\r\n"
    );

    replace_in_files(
        std::slice::from_ref(&path),
        "1;",
        &SearchOptions::default(),
        "$1;",
    )
    .unwrap();
    assert!(fs::read_to_string(&path).unwrap().contains("cat = $1;"));
}

#[test]
fn invalid_regex_is_an_error() {
    let (_dir, roots) = workspace();
    let regex = SearchOptions {
        regex: true,
        ..Default::default()
    };
    assert!(search(&roots, "(", &regex, &AtomicBool::new(false), |_| {}).is_err());
}

#[test]
fn fuzzy_prefers_file_names() {
    let files: Vec<(String, String)> = ["main/readme.md", "src/main.rs", "docs/domain.txt"]
        .iter()
        .map(|p| (format!("/w/{p}"), p.to_string()))
        .collect();
    let hits = fuzzy_files(&files, "main", 10);
    assert_eq!(hits[0].relative, "src/main.rs");
}
