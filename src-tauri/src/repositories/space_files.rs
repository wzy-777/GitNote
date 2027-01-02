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
    /// 是否可能为文本文件（扩展名与常见文件名启发式，供 UI 提示；实际预览以读取结果为准）。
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
    let path = resolve_existing(root, rel)?;
    if !path.is_file() {
        return Err(AppError::Space("目标不是文件".into()));
    }
    let size = fs::metadata(&path)
        .map_err(|e| AppError::io_context("读取文件大小", &path, e))?
        .len();
    if size > max_bytes {
        return Err(AppError::SpaceFileTooLarge(
            "文件过大，无法在应用内预览".into(),
        ));
    }
    let bytes = fs::read(&path).map_err(|e| AppError::io_context("读取文件", &path, e))?;
    if looks_binary(&bytes) {
        return Err(AppError::SpaceFileNotText(
            "文件不是文本，无法预览".into(),
        ));
    }
    String::from_utf8(bytes).map_err(|_| {
        AppError::SpaceFileNotText("文件不是 UTF-8 文本，无法预览".into())
    })
}

/// 只检查前 8 KiB 是否含 NUL 字节：与常见编辑器和 Git 的二进制检测口径一致。
fn looks_binary(bytes: &[u8]) -> bool {
    const BINARY_SCAN_BYTES: usize = 8 * 1024;
    bytes[..bytes.len().min(BINARY_SCAN_BYTES)].contains(&0)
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
    let path = resolve_existing(root, rel)?;
    if !path.is_dir() {
        return Err(AppError::Space("目标不是目录".into()));
    }
    Ok(path)
}

/// 解析存在的目标：把 `resolve_contained` 的内部 `TargetMissing` 标记转成独立错误码，
/// 前端据此显示可本地化的「文件不存在或已被移动」，不把协议标记暴露给用户。
fn resolve_existing(root: &Path, rel: &str) -> Result<PathBuf, AppError> {
    resolve_contained(root, rel).map_err(|error| match error {
        AppError::Space(message) if message.starts_with("TargetMissing:") => {
            AppError::SpaceFileNotFound("文件不存在或已被移动".into())
        }
        other => other,
    })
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
        "md", "markdown", "mdx", "txt", "text", "json", "jsonc", "json5", "yaml", "yml", "toml",
        "ini", "conf", "cfg", "properties", "csv", "tsv", "log", "xml", "html", "htm", "xhtml",
        "svg", "css", "scss", "less", "js", "mjs", "cjs", "jsx", "ts", "mts", "cts", "tsx", "vue",
        "svelte", "rs", "go", "py", "pyw", "rb", "java", "kt", "kts", "swift", "c", "h", "cc",
        "cpp", "cxx", "hpp", "hh", "cs", "php", "sh", "bash", "zsh", "fish", "ps1", "bat", "cmd",
        "sql", "graphql", "gql", "lua", "r", "pl", "pm", "dart", "proto", "diff", "patch",
        "gitignore", "gitattributes", "editorconfig", "env", "lock", "gradle", "groovy", "hbs",
        "ejs", "twig", "nix", "tf", "hcl",
    ];
    let name = path
        .file_name()
        .and_then(|name| name.to_str())
        .map(str::to_ascii_lowercase);
    if name.as_deref().is_some_and(is_text_filename) {
        return true;
    }
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| TEXT_EXTENSIONS.contains(&ext.to_ascii_lowercase().as_str()))
}

/// 无扩展名的常见文本文件（Makefile / LICENSE / 点文件等）。
fn is_text_filename(name: &str) -> bool {
    const TEXT_FILENAMES: &[&str] = &[
        "makefile", "gnumakefile", "dockerfile", "containerfile", "license", "licence", "readme",
        "changelog", "gemfile", "rakefile", "procfile", "caddyfile", "vagrantfile", ".gitignore",
        ".gitattributes", ".gitmodules", ".dockerignore", ".editorconfig", ".env", ".npmrc",
        ".nvmrc", ".prettierrc", ".eslintrc", ".babelrc",
    ];
    TEXT_FILENAMES.contains(&name)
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
        assert!(matches!(
            read_text(tmp.path(), "a.txt", 1),
            Err(AppError::SpaceFileTooLarge(_))
        ));

        fs::write(tmp.path().join("bin.dat"), [0xff, 0xfe, 0x00]).unwrap();
        assert!(matches!(
            read_text(tmp.path(), "bin.dat", 1024),
            Err(AppError::SpaceFileNotText(_))
        ));
    }

    #[test]
    fn rejects_nul_bytes_even_when_utf8() {
        let tmp = tempfile::tempdir().unwrap();
        fs::write(tmp.path().join("nul.txt"), b"hello\0world").unwrap();
        assert!(matches!(
            read_text(tmp.path(), "nul.txt", 1024),
            Err(AppError::SpaceFileNotText(_))
        ));
    }

    #[test]
    fn recognizes_common_text_names_without_extension() {
        for name in ["Makefile", "Dockerfile", "LICENSE", "README", ".gitignore", ".env"] {
            assert!(looks_like_text(Path::new(name)), "{name} 应识别为文本");
        }
        for name in ["image.png", "archive.zip", "app.exe", "video.mp4"] {
            assert!(!looks_like_text(Path::new(name)), "{name} 不应识别为文本");
        }
        assert!(looks_like_text(Path::new("component.tsx")));
        assert!(looks_like_text(Path::new("config.json5")));
    }

    #[test]
    fn rejects_escape_and_missing() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(list_entries(tmp.path(), "../").is_err());
        assert!(read_text(tmp.path(), "../secret", 1024).is_err());
        assert!(matches!(
            read_text(tmp.path(), "missing.md", 1024),
            Err(AppError::SpaceFileNotFound(_))
        ));
        assert!(matches!(
            list_entries(tmp.path(), "missing-dir"),
            Err(AppError::SpaceFileNotFound(_))
        ));
    }
}
