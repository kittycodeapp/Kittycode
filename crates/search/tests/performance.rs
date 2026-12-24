//! Timings on a large generated project. Not part of the normal run:
//! `cargo test --release -p purrsmith-search --test performance -- --ignored --nocapture`

use std::fs;
use std::sync::atomic::AtomicBool;
use std::time::Instant;

use purrsmith_search::{SearchOptions, fuzzy_files, list_files, search};

const FOLDERS: usize = 500;
const FILES_PER_FOLDER: usize = 100;

#[test]
#[ignore = "generates 50 000 files"]
fn a_project_of_fifty_thousand_files() {
    let dir = tempfile::tempdir().unwrap();
    let body = "fn value() -> u32 {\n    // some ordinary line of code\n    42\n}\n".repeat(30);
    for folder in 0..FOLDERS {
        let path = dir.path().join(format!("module_{folder:03}/src/component"));
        fs::create_dir_all(&path).unwrap();
        for file in 0..FILES_PER_FOLDER {
            let marker = if folder % 50 == 0 && file == 7 {
                "needle_in_haystack\n"
            } else {
                ""
            };
            fs::write(
                path.join(format!("item_{file:03}.rs")),
                format!("{body}{marker}"),
            )
            .unwrap();
        }
    }
    let roots = vec![dir.path().to_path_buf()];

    let started = Instant::now();
    let files = list_files(&roots, 200_000);
    println!("list {} files: {:?}", files.len(), started.elapsed());
    assert_eq!(files.len(), FOLDERS * FILES_PER_FOLDER);

    let started = Instant::now();
    let hits = fuzzy_files(&files, "mod499item099", 100);
    println!("fuzzy match: {:?}", started.elapsed());
    assert!(!hits.is_empty());

    let started = Instant::now();
    let summary = search(
        &roots,
        "needle_in_haystack",
        &SearchOptions::default(),
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    println!("search text: {:?}", started.elapsed());
    assert_eq!(summary.matches, FOLDERS / 50);
}
