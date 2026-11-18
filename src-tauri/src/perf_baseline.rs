//! 手动性能基准：运行 `pnpm perf:baseline`（Rust 部分为 `cargo test perf_baseline -- --ignored --nocapture`）。
//! 基准只输出耗时，不把机器差异写死成 CI 阈值；结果记录见 `docs/PERF_BASELINE.md`。

#[cfg(test)]
mod tests {
    use std::path::Path;
    use std::time::Instant;

    use crate::domain::note::NoteKind;
    use crate::repositories::git2_backend::Git2Backend;
    use crate::repositories::git_backend::GitBackend;
    use crate::services::{
        asset_service, note_service, search_service, sync_service, wiki_service,
    };

    fn write_fixture(root: &Path, count: usize) {
        for index in 0..count {
            let path = format!("notes/{index:04}.md");
            let content = format!("# Note {index}\n\n#tag-{index}\ncontent {index}");
            note_service::create_note(root, &path, NoteKind::Markdown, Some(&content)).unwrap();
        }
    }

    fn ms(started: Instant) -> f64 {
        started.elapsed().as_secs_f64() * 1_000.0
    }

    /// 当前进程 RSS（字节）；采样失败返回 None，不影响耗时测量。
    fn current_rss_bytes() -> Option<u64> {
        use sysinfo::{Pid, ProcessesToUpdate, System};
        let pid = Pid::from_u32(std::process::id());
        let mut system = System::new().ok()?;
        system.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
        system.process(pid).map(|process| process.memory())
    }

    /// 重复测量同一数据集，并在每轮结束后采样一次 RSS 作为近似峰值。
    fn measure_ms_with_peak<F: FnMut()>(iterations: usize, mut run: F) -> (Vec<f64>, Option<u64>) {
        let mut peak = None::<u64>;
        let values = (0..iterations)
            .map(|_| {
                let started = Instant::now();
                run();
                let elapsed = ms(started);
                if let Some(rss) = current_rss_bytes() {
                    peak = Some(peak.map_or(rss, |current| current.max(rss)));
                }
                elapsed
            })
            .collect();
        (values, peak)
    }

    fn report_with_peak(label: &str, values: &[f64], peak: Option<u64>) {
        let min = values.iter().copied().fold(f64::INFINITY, f64::min);
        let max = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let peak = peak
            .map(|bytes| format!("{:.1}MiB", bytes as f64 / 1024.0 / 1024.0))
            .unwrap_or_else(|| "n/a".to_string());
        eprintln!(
            "GitNote baseline: {label}_cold={:.1}ms {label}_min={min:.1}ms {label}_median={:.1}ms {label}_max={max:.1}ms {label}_peak_rss={peak} n={}",
            values[0],
            median(values),
            values.len()
        );
    }

    fn median(values: &[f64]) -> f64 {
        let mut sorted = values.to_vec();
        sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
        sorted[sorted.len() / 2]
    }

    fn init_repo_with_commits(root: &Path, commits: usize) {
        git2::Repository::init(root).unwrap();
        let backend = Git2Backend;
        for index in 0..commits {
            std::fs::write(
                root.join(format!("commit-{index:04}.md")),
                format!("{index}\n"),
            )
            .unwrap();
            backend
                .commit_all(root.to_str().unwrap(), &format!("perf {index}"))
                .unwrap();
        }
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_1000_notes_search_and_first_index() {
        let fixture = tempfile::tempdir().unwrap();
        write_fixture(fixture.path(), 1_000);

        let search_started = Instant::now();
        let results = search_service::search_notes(fixture.path(), "content 999").unwrap();
        let search_ms = ms(search_started);

        let index_started = Instant::now();
        let index = wiki_service::wiki_index(fixture.path()).unwrap();
        let index_ms = ms(index_started);

        assert_eq!(results.len(), 1);
        assert_eq!(index.len(), 1_000);
        eprintln!(
            "GitNote baseline: search_1000={search_ms:.1}ms first_wiki_index_1000={index_ms:.1}ms"
        );
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_10000_notes_search_and_first_index() {
        let fixture = tempfile::tempdir().unwrap();
        write_fixture(fixture.path(), 10_000);

        let (search, search_peak) = measure_ms_with_peak(3, || {
            let results = search_service::search_notes(fixture.path(), "content 9999").unwrap();
            assert_eq!(results.len(), 1);
        });
        report_with_peak("search_10000", &search, search_peak);

        let (index, index_peak) = measure_ms_with_peak(3, || {
            let notes = wiki_service::wiki_index(fixture.path()).unwrap();
            assert_eq!(notes.len(), 10_000);
        });
        report_with_peak("first_wiki_index_10000", &index, index_peak);

        let (tree, tree_peak) = measure_ms_with_peak(3, || {
            let node = note_service::list_tree(fixture.path()).unwrap();
            let notes_folder = node
                .children
                .iter()
                .find(|child| child.name == "notes")
                .unwrap();
            assert_eq!(notes_folder.children.len(), 10_000);
        });
        report_with_peak("tree_10000_notes", &tree, tree_peak);
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_5000_line_note_read() {
        let fixture = tempfile::tempdir().unwrap();
        let content = (0..5_000)
            .map(|line| format!("line {line}\n"))
            .collect::<String>();
        let started = Instant::now();
        note_service::create_note(
            fixture.path(),
            "large.md",
            NoteKind::Markdown,
            Some(&content),
        )
        .unwrap();
        let read = note_service::read_note(fixture.path(), "large.md").unwrap();
        let elapsed_ms = ms(started);
        assert_eq!(read.content.lines().count(), 5_000);
        eprintln!("GitNote baseline: write_read_5000_lines={elapsed_ms:.1}ms");
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_batch_import_1000_notes() {
        let fixture = tempfile::tempdir().unwrap();
        let started = Instant::now();
        for index in 0..1_000 {
            note_service::import_note(
                fixture.path(),
                "imports",
                &format!("note-{index}.md"),
                "# Imported\n",
            )
            .unwrap();
        }
        let elapsed_ms = ms(started);
        assert_eq!(
            note_service::list_notes(fixture.path()).unwrap().len(),
            1_000
        );
        eprintln!("GitNote baseline: batch_import_1000={elapsed_ms:.1}ms");
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_asset_import_20mb() {
        let fixture = tempfile::tempdir().unwrap();
        let source = fixture.path().join("large.bin");
        std::fs::write(&source, vec![0u8; 20 * 1024 * 1024]).unwrap();

        let started = Instant::now();
        let info = asset_service::import_asset(fixture.path(), source.to_str().unwrap()).unwrap();
        let elapsed_ms = ms(started);

        assert!(fixture.path().join(&info.path).is_file());
        eprintln!("GitNote baseline: asset_import_20mb={elapsed_ms:.1}ms");
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_tree_1000_notes() {
        let fixture = tempfile::tempdir().unwrap();
        write_fixture(fixture.path(), 1_000);

        let started = Instant::now();
        let tree = note_service::list_tree(fixture.path()).unwrap();
        let elapsed_ms = ms(started);

        let notes_folder = tree
            .children
            .iter()
            .find(|node| node.name == "notes")
            .unwrap();
        assert_eq!(notes_folder.children.len(), 1_000);
        eprintln!("GitNote baseline: tree_1000_notes={elapsed_ms:.1}ms");
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_sync_status_300_commits() {
        let fixture = tempfile::tempdir().unwrap();
        init_repo_with_commits(fixture.path(), 300);

        let started = Instant::now();
        let status = sync_service::status(&Git2Backend, fixture.path()).unwrap();
        let elapsed_ms = ms(started);

        assert!(!status.has_uncommitted);
        assert!(!status.conflicted);
        eprintln!("GitNote baseline: sync_status_300_commits={elapsed_ms:.1}ms");
    }

    const SYNC_FOLDER_FILES: usize = 1_000;
    const SYNC_FOLDER_LARGE_FILES: usize = 5;
    const SYNC_FOLDER_LARGE_BYTES: usize = 20 * 1024 * 1024;

    fn write_sync_folder_fixture(root: &Path) {
        for index in 0..SYNC_FOLDER_FILES {
            let dir = root.join(["docs", "assets", "misc"][index % 3]);
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join(format!("file-{index:04}.bin")), vec![0u8; 1024]).unwrap();
        }
        let assets = root.join("assets");
        std::fs::create_dir_all(&assets).unwrap();
        for index in 0..SYNC_FOLDER_LARGE_FILES {
            std::fs::write(
                assets.join(format!("large-{index}.bin")),
                vec![0u8; SYNC_FOLDER_LARGE_BYTES],
            )
            .unwrap();
        }
    }

    /// 模拟 Sync Folder 的路径/元数据索引：递归读取目录项，不解析文件内容。
    fn scan_sync_folder(root: &Path) -> (usize, u64) {
        let mut files = 0;
        let mut bytes = 0;
        let mut dirs = vec![root.to_path_buf()];
        while let Some(dir) = dirs.pop() {
            for entry in std::fs::read_dir(&dir).unwrap() {
                let entry = entry.unwrap();
                let meta = entry.metadata().unwrap();
                if meta.is_dir() {
                    dirs.push(entry.path());
                } else {
                    files += 1;
                    bytes += meta.len();
                }
            }
        }
        (files, bytes)
    }

    #[test]
    #[ignore = "manual performance baseline"]
    fn perf_baseline_sync_folder_dataset() {
        let fixture = tempfile::tempdir().unwrap();
        let root = fixture.path();

        let write_started = Instant::now();
        write_sync_folder_fixture(root);
        let write_ms = ms(write_started);

        let expected_files = SYNC_FOLDER_FILES + SYNC_FOLDER_LARGE_FILES;
        let expected_bytes = (SYNC_FOLDER_FILES as u64) * 1024
            + (SYNC_FOLDER_LARGE_FILES as u64) * SYNC_FOLDER_LARGE_BYTES as u64;
        let (scans, scan_peak) = measure_ms_with_peak(3, || {
            let (files, bytes) = scan_sync_folder(root);
            assert_eq!(files, expected_files);
            assert_eq!(bytes, expected_bytes);
        });
        report_with_peak("sync_folder_scan", &scans, scan_peak);

        git2::Repository::init(root).unwrap();
        Git2Backend
            .commit_all(root.to_str().unwrap(), "perf: sync folder fixture")
            .unwrap();
        let (statuses, status_peak) = measure_ms_with_peak(3, || {
            let status = sync_service::status(&Git2Backend, root).unwrap();
            assert!(!status.has_uncommitted);
        });
        report_with_peak("sync_folder_git_status", &statuses, status_peak);

        eprintln!(
            "GitNote baseline: sync_folder_fixture_write={write_ms:.1}ms files={SYNC_FOLDER_FILES} large={SYNC_FOLDER_LARGE_FILES} bytes={expected_bytes}"
        );
    }
}
