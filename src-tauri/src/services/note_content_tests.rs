use super::*;

fn repo() -> tempfile::TempDir {
    tempfile::tempdir().unwrap()
}

fn write(root: &Path, rel: &str, content: &str) {
    let path = root.join(rel);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    std::fs::write(path, content).unwrap();
}

#[test]
fn plain_repo_reads_and_writes_verbatim() {
    let tmp = repo();
    let root = tmp.path();
    write(root, "a.md", "# 明文");

    let read = read_file(root, &root.join("a.md")).unwrap();
    assert_eq!(read.text.as_deref(), Some("# 明文"));

    write_text(root, "b.md", "# 新笔记").unwrap();
    assert_eq!(
        std::fs::read_to_string(root.join("b.md")).unwrap(),
        "# 新笔记"
    );
}

#[test]
fn missing_note_reports_not_found() {
    let tmp = repo();
    assert!(matches!(
        read_file(tmp.path(), &tmp.path().join("nope.md")),
        Err(AppError::NoteNotFound(_))
    ));
    assert!(matches!(
        overwrite_text(tmp.path(), "nope.md", "# late"),
        Err(AppError::NoteNotFound(_))
    ));
    assert!(!tmp.path().join("nope.md").exists());
}
