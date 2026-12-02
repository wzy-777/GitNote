//! 故障恢复演练：把「数据安全」关键场景固化为可重复运行的自动化测试。
//!
//! 覆盖场景：保存失败、误删（从 Git 历史恢复）。
//! 对应文档见 `docs/INCIDENT_RECOVERY.md`。

#[cfg(test)]
mod tests {
    use std::fs;
    use std::path::Path;

    use tempfile::tempdir;

    use crate::domain::note::NoteKind;
    use crate::repositories::git2_backend::Git2Backend;
    use crate::repositories::git_backend::GitBackend;
    use crate::services::{history_service, note_service};

    fn init_repo(path: &Path) {
        let repo = git2::Repository::init(path).unwrap();
        let mut config = repo.config().unwrap();
        config.set_str("user.name", "GitNote").unwrap();
        config.set_str("user.email", "gitnote@localhost").unwrap();
    }

    fn commit_all_id(path: &Path, message: &str) -> String {
        Git2Backend
            .commit_all(path.to_str().unwrap(), message)
            .unwrap()
            .expect("演练仓库应有待提交内容")
    }

    fn set_writable(path: &Path, writable: bool) {
        let mut permissions = fs::metadata(path).unwrap().permissions();
        permissions.set_readonly(!writable);
        fs::set_permissions(path, permissions).unwrap();
    }

    /// 场景：保存失败（文件只读）后原内容不丢，恢复权限后可重试成功。
    #[test]
    fn drill_save_failure_keeps_original_content() {
        let repo = tempdir().unwrap();
        init_repo(repo.path());
        note_service::create_note(repo.path(), "note.md", NoteKind::Markdown, Some("v1")).unwrap();

        let file = repo.path().join("note.md");
        set_writable(&file, false);
        assert!(note_service::update_note(repo.path(), "note.md", "v2").is_err());
        assert_eq!(
            note_service::read_note(repo.path(), "note.md")
                .unwrap()
                .content,
            "v1"
        );

        set_writable(&file, true);
        note_service::update_note(repo.path(), "note.md", "v2").unwrap();
        assert_eq!(
            note_service::read_note(repo.path(), "note.md")
                .unwrap()
                .content,
            "v2"
        );
    }

    /// 场景：误删已提交的笔记后，可从 Git 历史恢复，内容与路径保持不变。
    #[test]
    fn drill_deleted_note_restores_from_git_history() {
        let repo = tempdir().unwrap();
        init_repo(repo.path());
        note_service::create_note(
            repo.path(),
            "notes/a.md",
            NoteKind::Markdown,
            Some("precious"),
        )
        .unwrap();
        let commit = commit_all_id(repo.path(), "init");
        note_service::delete_note(repo.path(), "notes/a.md").unwrap();
        assert!(!repo.path().join("notes/a.md").exists());

        history_service::restore_file(&Git2Backend, repo.path(), "notes/a.md", &commit).unwrap();
        assert_eq!(
            note_service::read_note(repo.path(), "notes/a.md")
                .unwrap()
                .content,
            "precious"
        );
    }

}
