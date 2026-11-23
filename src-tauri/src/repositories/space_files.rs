//! Sync Folder 文件浏览：只读列目录与读取文本预览。
//!
//! 所有路径都经 `resolve_contained` 做 canonical containment 检查；不跟随符号链接；
//! 列目录时跳过 `.git`，并复用仓库自身的 `.gitignore` 规则（通过 git2 判定）。
//! 该模块不创建笔记对象，也不把文件纳入笔记 / Wiki 索引。

use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

use serde::Serialize;

use crate::domain::error::AppError;
use crate::repositories::space_identity::{resolve_contained, validate_rel_path};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SpaceEntryKind {
    Dir,
    File,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceEntryDto {
    pub name: String,
    /// 相对 Space 根目录，统一 `/` 分隔。
    pub path: String,
    pub kind: SpaceEntryKind,
    pub size: u64,
    pub modified_at: u64,
    /// 是否可能为文本文件（扩展名启发式，仅用于 UI 决定是否提供预览）。
    pub is_text: bool,
}

/// 列出目录项；`rel` 为空表示 Space 根目录。
pub fn list_entries(root: &Path, rel: &str) -> Result<Vec<SpaceEntryDto>, AppError> {
    let dir = resolve_dir(root, rel)?;
    let repo = git2::Repository::open(root).ok();
    let mut entries = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| AppError::io_context("读取目录", &dir, e))? {
        let entry = entry.map_err(|e| AppError::io_context("读取目录项", &dir, e))?;
        let file_type = entry
            .file_type()
            .map_err(|e| AppError::io_context("读取目录项类型", &entry.path(), e))?;
        if file_type.is_symlink() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ".git" {
            continue;
        }
        let path = join_rel(rel, &name);
        if repo
            .as_ref()
            .and_then(|repo| repo.is_path_ignored(Path::new(&path)).ok())
            .unwrap_or(false)
        {
            continue;
        }
        let metadata = entry.metadata().ok();
        let is_dir = file_type.is_dir();
        let is_text = !is_dir && looks_like_text(Path::new(&path));
        entries.push(SpaceEntryDto {
            name,
            path,
            kind: if is_dir {
                SpaceEntryKind::Dir
            } else {
                SpaceEntryKind::File
            },
            size: if is_dir {
                0
            } else {
                metadata.as_ref().map(|m| m.len()).unwrap_or(0)
            },
            modified_at: metadata
                .and_then(|m| m.modified().ok())
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0),
            is_text,
        });
    }
    entries.sort_by(|a, b| {
        let a_dir = a.kind == SpaceEntryKind::Dir;
        let b_dir = b.kind == SpaceEntryKind::Dir;
        b_dir
            .cmp(&a_dir)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(entries)
}

/// 读取文本文件；超过 `max_bytes` 或非 UTF-8 时拒绝，避免把大文件 / 二进制灌进前端。
pub fn read_text(root: &Path, rel: &str, max_bytes: u64) -> Result<String, AppError> {
    validate_rel_path(rel)?;
    let path = resolve_contained(root, rel)?;
    if !path.is_file() {
        return Err(AppError::Space("目标不是文件".into()));
    }
    let size = fs::metadata(&path)
        .map_err(|e| AppError::io_context("读取文件大小", &path, e))?
        .len();
    if size > max_bytes {
        return Err(AppError::Space("文件过大，无法在应用内预览".into()));
    }
    let bytes = fs::read(&path).map_err(|e| AppError::io_context("读取文件", &path, e))?;
    String::from_utf8(bytes).map_err(|_| AppError::Space("文件不是 UTF-8 文本，无法预览".into()))
}

fn resolve_dir(root: &Path, rel: &str) -> Result<PathBuf, AppError> {
    if rel.is_empty() {
        let dir = root
            .canonicalize()
            .map_err(|e| AppError::io_context("解析 Space 根目录", root, e))?;
        if !dir.is_dir() {
            return Err(AppError::Space("Space 根目录不可用".into()));
        }
        return Ok(dir);
    }
    let path = resolve_contained(root, rel)?;
    if !path.is_dir() {
        return Err(AppError::Space("目标不是目录".into()));
    }
    Ok(path)
}

fn join_rel(parent: &str, name: &str) -> String {
    if parent.is_empty() {
        name.to_string()
    } else {
        format!("{parent}/{name}")
    }
}

fn looks_like_text(path: &Path) -> bool {
    const TEXT_EXTENSIONS: &[&str] = &[
        "md", "markdown", "txt", "text", "json", "jsonc", "yaml", "yml", "toml", "ini", "conf",
        "csv", "tsv", "log", "xml", "html", "htm", "css", "scss", "less", "js", "jsx", "ts",
        "tsx", "vue", "svelte", "rs", "go", "py", "rb", "java", "kt", "swift", "c", "h", "cc",
        "cpp", "hpp", "cs", "php", "sh", "bash", "zsh", "fish", "ps1", "bat", "sql", "graphql",
        "gitignore", "gitattributes", "editorconfig", "env", "lock",
    ];
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| TEXT_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_dirs_first_and_skips_git_dir() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join(".git")).unwrap();
        fs::create_dir_all(tmp.path().join("docs")).unwrap();
        fs::write(tmp.path().join("b.txt"), "bbb").unwrap();
        fs::write(tmp.path().join("a.md"), "a").unwrap();

        let entries = list_entries(tmp.path(), "").unwrap();
        let names: Vec<_> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert_eq!(names, vec!["docs", "a.md", "b.txt"]);
        assert_eq!(entries[0].kind, SpaceEntryKind::Dir);
        assert_eq!(entries[1].path, "a.md");
        assert!(entries[1].is_text);
    }

    #[test]
    fn nested_paths_are_slash_separated() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join("docs")).unwrap();
        fs::write(tmp.path().join("docs/a.md"), "x").unwrap();
        let entries = list_entries(tmp.path(), "docs").unwrap();
        assert_eq!(entries[0].path, "docs/a.md");
    }

    #[test]
    fn honors_gitignore() {
        let tmp = tempfile::tempdir().unwrap();
        git2::Repository::init(tmp.path()).unwrap();
        fs::write(tmp.path().join(".gitignore"), "secret.txt\n").unwrap();
        fs::write(tmp.path().join("secret.txt"), "x").unwrap();
        fs::write(tmp.path().join("open.txt"), "x").unwrap();
        let entries = list_entries(tmp.path(), "").unwrap();
        let names: Vec<_> = entries.iter().map(|entry| entry.name.as_str()).collect();
        assert!(names.contains(&"open.txt"));
        assert!(!names.contains(&"secret.txt"));
    }

    #[test]
    fn reads_utf8_only_and_enforces_size_limit() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("a.txt"), "你好").unwrap();
        assert_eq!(read_text(tmp.path(), "a.txt", 1024).unwrap(), "你好");
        assert!(read_text(tmp.path(), "a.txt", 1).is_err());

        fs::write(tmp.path().join("bin.dat"), [0xff, 0xfe, 0x00]).unwrap();
        assert!(read_text(tmp.path(), "bin.dat", 1024).is_err());
    }

    #[test]
    fn rejects_escape_and_missing() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(list_entries(tmp.path(), "../").is_err());
        assert!(read_text(tmp.path(), "../secret", 1024).is_err());
    }
}
