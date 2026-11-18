//! 笔记正文读写唯一入口。
//!
//! 搜索、wiki 索引、列表取标题、AI 检索上下文与编辑器读写都经过这里，
//! 保证路径校验、错误语义与编码处理只有一处实现。

use std::path::Path;

use crate::domain::error::AppError;
use crate::repositories::note_files;

/// 扫描类读取的结果：读取失败时为 None，调用方降级处理。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NoteRead {
    pub text: Option<String>,
}

impl NoteRead {
    fn plain(text: String) -> Self {
        Self { text: Some(text) }
    }

    /// 读取失败（IO）时的占位：列表等场景只降级为「无标题」，不中断整仓扫描。
    pub fn unreadable() -> Self {
        Self { text: None }
    }
}

/// 读取一篇笔记（列表 / 搜索 / wiki / AI 上下文 / 打开笔记共用）。
pub fn read_file(root: &Path, file: &Path) -> Result<NoteRead, AppError> {
    Ok(NoteRead::plain(read_raw(root, file)?))
}

/// 写入笔记。
pub fn write_text(root: &Path, rel: &str, content: &str) -> Result<(), AppError> {
    note_files::write_note(root, rel, content)
}

/// 独占创建新笔记：目标已存在时返回 `NoteExists`，不静默覆盖。
pub fn write_text_new(root: &Path, rel: &str, content: &str) -> Result<(), AppError> {
    note_files::write_note_new(root, rel, content)
}

/// 覆盖已有笔记：目标不存在时返回 `NoteNotFound`，不创建父目录或空文件。
pub fn overwrite_text(root: &Path, rel: &str, content: &str) -> Result<(), AppError> {
    note_files::overwrite_note(root, rel, content)
}

fn read_raw(root: &Path, file: &Path) -> Result<String, AppError> {
    // 复用仓库相对路径校验（含隐藏段/路径穿越防御）与 NoteNotFound 语义。
    note_files::read_note(root, &rel_of(root, file))
}

fn rel_of(root: &Path, file: &Path) -> String {
    file.strip_prefix(root)
        .map(crate::domain::path::to_slash)
        .unwrap_or_else(|_| crate::domain::path::to_slash(file))
}

#[cfg(test)]
#[path = "note_content_tests.rs"]
mod note_content_tests;
