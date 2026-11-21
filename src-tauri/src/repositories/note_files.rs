use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

use crate::domain::error::AppError;
use crate::domain::note::is_note_file;
use crate::domain::path::to_slash;
use crate::repositories::asset_files;
use crate::repositories::file_storage::is_hidden;

/// 仓库相对路径校验：拒绝空、绝对路径、`..`、以 `.` 开头的路径段（路径穿越防御）。
pub fn validate_rel_path(rel: &str) -> Result<PathBuf, AppError> {
    let invalid = || AppError::InvalidPath(rel.to_string());
    if rel.is_empty() || Path::new(rel).is_absolute() {
        return Err(invalid());
    }
    for component in Path::new(rel).components() {
        match component {
            Component::Normal(seg) if !seg.to_string_lossy().starts_with('.') => {}
            _ => return Err(invalid()),
        }
    }
    Ok(PathBuf::from(rel))
}

/// 符号链接防御（R1）：词法校验之上，对目标路径已存在的最近祖先做 canonicalize，
/// 断言解析结果仍以 canonical 化的仓库 root 为前缀，阻止经符号链接读写仓库外文件。
/// 目标本身可能不存在（新建笔记），此时逐段回退到已存在的祖先再拼接剩余路径段。
/// 校验通过后返回 `root.join(rel)` 原样路径（解析结果只用于前缀断言，保持调用方路径语义不变）。
pub(crate) fn resolve_within_root(root: &Path, rel: &Path) -> Result<PathBuf, AppError> {
    let invalid = || AppError::InvalidPath(rel.to_string_lossy().into_owned());
    let root_canon = fs::canonicalize(root)
        .map_err(|err| AppError::io_context("解析仓库根目录失败", root, err))?;
    let mut ancestor = root.join(rel);
    loop {
        match fs::canonicalize(&ancestor) {
            Ok(canon) => {
                if !canon.starts_with(&root_canon) {
                    return Err(invalid());
                }
                return Ok(root.join(rel));
            }
            // 目标或中间段尚不存在：回退到父目录再试，root 本身必存在故循环必然终止
            Err(_) if ancestor.pop() => {}
            Err(_) => return Err(invalid()),
        }
    }
}

pub fn read_note(root: &Path, rel: &str) -> Result<String, AppError> {
    let path = resolve_within_root(root, &validate_rel_path(rel)?)?;
    if !path.is_file() {
        return Err(AppError::NoteNotFound(rel.to_string()));
    }
    fs::read_to_string(&path).map_err(|err| AppError::io_context("读取失败", &path, err))
}

/// 写入笔记，自动创建父目录。
pub fn write_note(root: &Path, rel: &str, content: &str) -> Result<(), AppError> {
    let path = resolve_within_root(root, &validate_rel_path(rel)?)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| AppError::io_context("创建目录失败", parent, err))?;
    }
    fs::write(&path, content).map_err(|err| AppError::io_context("写入失败", &path, err))
}

/// 独占创建笔记：目标已存在时返回 `NoteExists`，绝不静默覆盖（MCP `create_note` 使用）。
pub fn write_note_new(root: &Path, rel: &str, content: &str) -> Result<(), AppError> {
    let path = resolve_within_root(root, &validate_rel_path(rel)?)?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| AppError::io_context("创建目录失败", parent, err))?;
    }
    let mut file = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map_err(|err| match err.kind() {
            std::io::ErrorKind::AlreadyExists => AppError::NoteExists(rel.to_string()),
            _ => AppError::io_context("创建失败", &path, err),
        })?;
    if let Err(err) = file.write_all(content.as_bytes()) {
        drop(file);
        let _ = fs::remove_file(&path);
        return Err(AppError::io_context("写入失败", &path, err));
    }
    Ok(())
}

/// 覆盖已有笔记；目标不存在时返回 `NoteNotFound`，绝不隐式创建文件。
pub fn overwrite_note(root: &Path, rel: &str, content: &str) -> Result<(), AppError> {
    let path = resolve_within_root(root, &validate_rel_path(rel)?)?;
    let mut file = fs::OpenOptions::new()
        .write(true)
        .truncate(true)
        .open(&path)
        .map_err(|err| match err.kind() {
            std::io::ErrorKind::NotFound => AppError::NoteNotFound(rel.to_string()),
            _ => AppError::io_context("写入失败", &path, err),
        })?;
    file.write_all(content.as_bytes())
        .map_err(|err| AppError::io_context("写入失败", &path, err))
}

/// 导入外部 Markdown 笔记：在当前目录生成不冲突的 `<stem>.md` 目标路径（只计算不写入）。
/// 文件名经规范化（复用资产文件名清理规则，兼容 CJK），扩展名统一归一化为 `.md`。
pub fn unique_note_path(root: &Path, dir: &str, file_name: &str) -> Result<String, AppError> {
    let dir = if dir.trim().is_empty() {
        PathBuf::new()
    } else {
        validate_rel_path(dir)?
    };
    let sanitized = asset_files::sanitize_file_name(file_name);
    let stem = Path::new(&sanitized)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "imported".to_string());
    let mut candidate = dir.join(format!("{stem}.md"));
    let mut i = 1;
    while root.join(&candidate).exists() {
        candidate = dir.join(format!("{stem}-{i}.md"));
        i += 1;
    }
    Ok(crate::domain::path::to_slash(&candidate))
}

pub fn move_note(root: &Path, from: &str, to: &str) -> Result<(), AppError> {
    let src = resolve_within_root(root, &validate_rel_path(from)?)?;
    let dst = resolve_within_root(root, &validate_rel_path(to)?)?;
    if !src.is_file() {
        return Err(AppError::NoteNotFound(from.to_string()));
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| AppError::io_context("创建目录失败", parent, err))?;
    }
    fs::rename(&src, &dst).map_err(|err| AppError::io_context("移动失败", &src, err))
}

/// 永久删除单篇笔记（不进入回收站）。
pub fn delete_note(root: &Path, rel: &str) -> Result<(), AppError> {
    let target = resolve_within_root(root, &validate_rel_path(rel)?)?;
    if !target.is_file() {
        return Err(AppError::NoteNotFound(rel.to_string()));
    }
    fs::remove_file(&target).map_err(|err| AppError::io_context("删除失败", &target, err))
}

/// 永久删除目录及其中的全部笔记（不进入回收站）。
/// 目录内存在附件等非笔记文件时拒绝删除，避免永久误删用户数据。
pub fn delete_folder(root: &Path, rel: &str) -> Result<(), AppError> {
    let target = resolve_within_root(root, &validate_rel_path(rel)?)?;
    if !target.is_dir() {
        return Err(AppError::NoteNotFound(rel.to_string()));
    }
    ensure_only_note_files(&target)?;
    fs::remove_dir_all(&target).map_err(|err| AppError::io_context("删除目录失败", &target, err))
}

/// 目录（含子目录）内存在「非笔记且非隐藏」条目（含符号链接）时拒绝删除；
/// 错误消息最多列出前几个文件名。隐藏文件（如 `.DS_Store`）除外，避免 macOS 误伤。
fn ensure_only_note_files(dir: &Path) -> Result<(), AppError> {
    const MAX_LISTED: usize = 3;
    let mut offenders: Vec<String> = Vec::new();
    collect_non_note_files(dir, dir, &mut offenders, MAX_LISTED)?;
    if offenders.is_empty() {
        return Ok(());
    }
    Err(AppError::FolderHasNonNoteFiles(format!(
        "目录包含非笔记文件，已取消删除（请先移出）：{}",
        offenders.join("、")
    )))
}

fn collect_non_note_files(
    base: &Path,
    dir: &Path,
    out: &mut Vec<String>,
    max: usize,
) -> Result<(), AppError> {
    if out.len() >= max {
        return Ok(());
    }
    let entries = fs::read_dir(dir).map_err(|err| AppError::io_context("列目录失败", dir, err))?;
    for entry in entries {
        let entry = entry.map_err(|err| AppError::io_context("列目录失败", dir, err))?;
        let file_type = entry
            .file_type()
            .map_err(|err| AppError::io_context("读取文件类型失败", dir, err))?;
        let path = entry.path();
        if is_hidden(&path) {
            continue;
        }
        // 符号链接（含指向祖先的目录链接）不跟随，按非笔记条目计入，拒绝删除以防误删
        if file_type.is_symlink() || (file_type.is_file() && !is_note_file(&path)) {
            let shown = path.strip_prefix(base).unwrap_or(&path);
            out.push(to_slash(shown));
        } else if file_type.is_dir() {
            collect_non_note_files(base, &path, out, max)?;
        }
        if out.len() >= max {
            return Ok(());
        }
    }
    Ok(())
}

/// 转换笔记类型：写入新扩展名文件后删除原文件（内容已由前端转换好）。
pub fn convert_note(root: &Path, from: &str, to: &str, content: &str) -> Result<(), AppError> {
    let src = resolve_within_root(root, &validate_rel_path(from)?)?;
    let dst = resolve_within_root(root, &validate_rel_path(to)?)?;
    if !src.is_file() {
        return Err(AppError::NoteNotFound(from.to_string()));
    }
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| AppError::io_context("创建目录失败", parent, err))?;
    }
    fs::write(&dst, content).map_err(|err| AppError::io_context("写入失败", &dst, err))?;
    // 删除源文件失败时回滚新文件，避免新旧两份并存造成内容分叉
    if let Err(err) = fs::remove_file(&src) {
        let _ = fs::remove_file(&dst);
        return Err(AppError::io_context("删除源文件失败", &src, err));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn setup() -> (tempfile::TempDir, PathBuf) {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        (tmp, root)
    }

    #[test]
    fn rejects_traversal_and_hidden_segments() {
        for bad in [
            "../a.md",
            "/abs/a.md",
            "a/../b.md",
            ".hidden/a.md",
            "a/.b.md",
            "",
        ] {
            assert!(validate_rel_path(bad).is_err(), "should reject: {bad}");
        }
        assert!(validate_rel_path("daily/2026-08-30.md").is_ok());
    }

    #[test]
    fn write_read_roundtrip_creates_parents() {
        let (_t, root) = setup();
        write_note(&root, "a/b.md", "# hi").unwrap();
        assert_eq!(read_note(&root, "a/b.md").unwrap(), "# hi");
    }

    #[test]
    fn write_note_new_refuses_existing_file() {
        let (_t, root) = setup();
        write_note_new(&root, "a/b.md", "# new").unwrap();
        assert_eq!(read_note(&root, "a/b.md").unwrap(), "# new");
        assert!(matches!(
            write_note_new(&root, "a/b.md", "# overwrite"),
            Err(AppError::NoteExists(_))
        ));
        assert_eq!(read_note(&root, "a/b.md").unwrap(), "# new", "不得覆盖原文");
        assert!(write_note_new(&root, "../evil.md", "x").is_err());
    }

    #[test]
    fn overwrite_existing_note_but_never_recreates_missing_file() {
        let (_t, root) = setup();
        write_note(&root, "a.md", "# old").unwrap();
        overwrite_note(&root, "a.md", "# new").unwrap();
        assert_eq!(read_note(&root, "a.md").unwrap(), "# new");

        assert!(matches!(
            overwrite_note(&root, "missing.md", "# late"),
            Err(AppError::NoteNotFound(_))
        ));
        assert!(!root.join("missing.md").exists());
    }

    #[test]
    fn read_missing_returns_not_found() {
        let (_t, root) = setup();
        assert!(matches!(
            read_note(&root, "nope.md"),
            Err(AppError::NoteNotFound(_))
        ));
    }

    #[test]
    fn move_roundtrip_moves_file_between_folders() {
        let (_t, root) = setup();
        write_note(&root, "old.md", "x").unwrap();
        move_note(&root, "old.md", "sub/new.md").unwrap();
        assert_eq!(read_note(&root, "sub/new.md").unwrap(), "x");
        assert!(read_note(&root, "old.md").is_err());
    }

    #[test]
    fn convert_replaces_content_and_removes_source() {
        let (_t, root) = setup();
        write_note(&root, "a.md", "# 旧内容").unwrap();
        convert_note(&root, "a.md", "a.gitnote", "{\"type\":\"doc\"}").unwrap();
        assert_eq!(read_note(&root, "a.gitnote").unwrap(), "{\"type\":\"doc\"}");
        assert!(read_note(&root, "a.md").is_err());
        assert!(!root.join("a.md").exists());
    }

    #[test]
    fn convert_reverse_direction_also_removes_source() {
        let (_t, root) = setup();
        write_note(&root, "a.gitnote", "{\"type\":\"doc\"}").unwrap();
        convert_note(&root, "a.gitnote", "a.md", "# 标题").unwrap();
        assert_eq!(read_note(&root, "a.md").unwrap(), "# 标题");
        assert!(!root.join("a.gitnote").exists());
    }

    #[test]
    fn delete_note_removes_file_permanently() {
        let (_t, root) = setup();
        write_note(&root, "daily/a.md", "# a").unwrap();
        delete_note(&root, "daily/a.md").unwrap();
        assert!(!root.join("daily/a.md").exists());

        assert!(matches!(
            delete_note(&root, "daily/a.md"),
            Err(AppError::NoteNotFound(_))
        ));
    }

    #[test]
    fn delete_folder_removes_directory_recursively() {
        let (_t, root) = setup();
        write_note(&root, "daily/a.md", "# a").unwrap();
        write_note(&root, "daily/sub/b.md", "# b").unwrap();
        delete_folder(&root, "daily").unwrap();
        assert!(!root.join("daily").exists());

        assert!(matches!(
            delete_folder(&root, "daily"),
            Err(AppError::NoteNotFound(_))
        ));
    }

    #[test]
    fn delete_folder_refuses_non_note_files() {
        let (_t, root) = setup();
        write_note(&root, "daily/a.md", "# a").unwrap();
        fs::write(root.join("daily/pic.png"), b"png").unwrap();
        assert!(matches!(
            delete_folder(&root, "daily"),
            Err(AppError::FolderHasNonNoteFiles(_))
        ));
        assert!(root.join("daily/a.md").exists());
        assert!(root.join("daily/pic.png").exists());
    }

    #[test]
    fn delete_folder_allows_hidden_files() {
        let (_t, root) = setup();
        write_note(&root, "daily/a.md", "# a").unwrap();
        fs::write(root.join("daily/.DS_Store"), b"x").unwrap();
        delete_folder(&root, "daily").unwrap();
        assert!(!root.join("daily").exists());
    }

    #[test]
    fn convert_missing_source_returns_not_found() {
        let (_t, root) = setup();
        assert!(matches!(
            convert_note(&root, "nope.md", "nope.gitnote", "{}"),
            Err(AppError::NoteNotFound(_))
        ));
    }

    #[test]
    fn unique_note_path_normalizes_and_avoids_collisions() {
        let (_t, root) = setup();
        write_note(&root, "a.md", "# a").unwrap();
        write_note(&root, "a-1.md", "# a1").unwrap();
        assert_eq!(unique_note_path(&root, "", "a.md").unwrap(), "a-2.md");
        // `.markdown` 统一归一化为 `.md`，并写入子目录
        assert_eq!(
            unique_note_path(&root, "sub", "notes.markdown").unwrap(),
            "sub/notes.md"
        );
        // 非法文件名 / 目录拒绝
        assert!(unique_note_path(&root, "../evil", "x.md").is_err());
        assert!(unique_note_path(&root, ".hidden", "x.md").is_err());
    }

    /// R1：指向仓库外文件的符号链接笔记不得被读出（返回 AppError 而非跟随链接）。
    #[cfg(unix)]
    #[test]
    fn read_rejects_symlink_escaping_root() {
        let (_t, root) = setup();
        let outside = tempfile::NamedTempFile::new().unwrap();
        fs::write(outside.path(), "secret").unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("leak.md")).unwrap();
        assert!(matches!(
            read_note(&root, "leak.md"),
            Err(AppError::InvalidPath(_))
        ));
    }

    /// R1：经指向仓库外目录的符号链接写入 / 移动，必须拒绝且不产生任何外部文件。
    #[cfg(unix)]
    #[test]
    fn write_and_move_reject_symlinked_dir_escaping_root() {
        let (_t, root) = setup();
        let outside = tempfile::tempdir().unwrap();
        std::os::unix::fs::symlink(outside.path(), root.join("out")).unwrap();

        assert!(matches!(
            write_note(&root, "out/x.md", "payload"),
            Err(AppError::InvalidPath(_))
        ));
        assert!(!outside.path().join("x.md").exists(), "不得写到仓库外");

        write_note(&root, "a.md", "x").unwrap();
        assert!(matches!(
            move_note(&root, "a.md", "out/a.md"),
            Err(AppError::InvalidPath(_))
        ));
        assert!(read_note(&root, "a.md").is_ok(), "源笔记不得被动");
        assert!(!outside.path().join("a.md").exists());
    }

    /// R1：仓库内部的符号链接（解析后仍在 root 内）不受影响。
    #[cfg(unix)]
    #[test]
    fn symlink_staying_inside_root_is_allowed() {
        let (_t, root) = setup();
        write_note(&root, "real/a.md", "# 内部").unwrap();
        std::os::unix::fs::symlink(root.join("real"), root.join("alias")).unwrap();
        assert_eq!(read_note(&root, "alias/a.md").unwrap(), "# 内部");
    }
}
