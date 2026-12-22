use serde::Serialize;

/// 搜索结果（search_notes 返回，与 src/api/types.ts 的 SearchResult 一致）
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    /// 相对仓库根目录的路径，如 "daily/2026-08-30.md"
    pub path: String,
    pub title: String,
    /// 首个命中行附近的上下文片段（原文，长度受限）
    pub snippet: String,
    /// 首个命中所在行号（1 起）
    pub line: u32,
    pub updated_at: u64,
    /// 笔记标签（用于前端标签 facet 与过滤）
    pub tags: Vec<String>,
}

/// 结构化搜索条件（类型 / 目录 / 标签，先过滤再截断）。
#[derive(Debug, Clone, Default)]
pub struct SearchFilters {
    /// "markdown" / "richText"（忽略大小写）；其它值忽略
    pub kind: Option<String>,
    /// 仓库相对目录前缀
    pub directory: Option<String>,
    /// 需要全部满足的标签（精确匹配或层级前缀）
    pub tags: Vec<String>,
}
