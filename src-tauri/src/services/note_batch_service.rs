//! 批量更新多篇笔记：先读取旧内容，任一写入失败时回滚已写文件。

use std::collections::BTreeSet;
use std::path::Path;

use crate::domain::error::AppError;
use crate::repositories::note_files;
use crate::services::note_content;

const MAX_BATCH_ITEMS: usize = 5000;

pub fn batch_update(root: &Path, updates: &[(String, String)]) -> Result<(), AppError> {
    if updates.is_empty() {
        return Ok(());
    }
    if updates.len() > MAX_BATCH_ITEMS {
        return Err(AppError::InvalidPath("批量更新条目过多".into()));
    }
    let mut seen = BTreeSet::new();
    for (rel, _) in updates {
        note_files::validate_rel_path(rel)?;
        if !seen.insert(rel.as_str()) {
            return Err(AppError::InvalidPath(format!("重复的笔记路径: {rel}")));
        }
    }
    let mut previous: Vec<(&str, String)> = Vec::with_capacity(updates.len());
    for (rel, _) in updates {
        let read = note_content::read_file(root, &root.join(rel))?;
        let Some(text) = read.text else {
            return Err(AppError::WikiConflict(format!("笔记不可读或已加密: {rel}")));
        };
        previous.push((rel.as_str(), text));
    }
    let mut written = 0usize;
    for (rel, content) in updates {
        if let Err(error) = note_content::overwrite_text(root, rel, content) {
            for (prev_rel, prev_content) in previous.iter().take(written) {
                let _ = note_content::overwrite_text(root, prev_rel, prev_content);
            }
            return Err(error);
        }
        written += 1;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn updates_multiple_notes() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::write(root.join("a.md"), "old a").unwrap();
        fs::write(root.join("b.md"), "old b").unwrap();
        batch_update(
            root,
            &[("a.md".into(), "new a".into()), ("b.md".into(), "new b".into())],
        )
        .unwrap();
        assert_eq!(fs::read_to_string(root.join("a.md")).unwrap(), "new a");
        assert_eq!(fs::read_to_string(root.join("b.md")).unwrap(), "new b");
    }

    #[test]
    fn rejects_duplicates_missing_files_and_invalid_paths_without_writing() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path();
        fs::write(root.join("a.md"), "old a").unwrap();
        assert!(batch_update(root, &[("a.md".into(), "1".into()), ("a.md".into(), "2".into())]).is_err());
        assert!(batch_update(root, &[("a.md".into(), "new".into()), ("missing.md".into(), "x".into())]).is_err());
        assert_eq!(fs::read_to_string(root.join("a.md")).unwrap(), "old a");
        assert!(batch_update(root, &[("../evil.md".into(), "x".into())]).is_err());
        assert!(batch_update(root, &[]).is_ok());
    }
}
