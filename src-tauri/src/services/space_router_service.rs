//! Space URI 路由：把 `gitnote://space/...` 解析为逻辑资源并做 mount 内 containment 检查。
//!
//! 路由只返回 `spaceId + 相对路径 + 类型`，不回传本机绝对路径。查找顺序为
//! Registry → 既有笔记仓库的 `.gitnote/space.json`；找不到时明确失败，不猜测、
//! 不改写 URI。

use std::path::{Path, PathBuf};

use tauri::AppHandle;

use crate::config::{repos, spaces};
use crate::domain::error::AppError;
use crate::domain::space::{ResolvedSpaceResourceDto, SpaceKind};
use crate::domain::space_uri::{parse_space_resource_uri, ResourceKind};
use crate::repositories::space_identity::{read_identity, resolve_contained};
use crate::repositories::space_files::{self, SpaceEntryDto};

/// 文本预览上限：超过后拒绝在应用内打开，避免把大文件灌进前端。
pub const MAX_PREVIEW_BYTES: u64 = 2 * 1024 * 1024;

/// 解析 URI 并校验目标存在且类型匹配。
pub fn resolve_uri(app: &AppHandle, uri: &str) -> Result<ResolvedSpaceResourceDto, AppError> {
    let resource =
        parse_space_resource_uri(uri).ok_or_else(|| AppError::Space("Space URI 不合法".into()))?;
    let (root, space_kind) = find_space_root(app, &resource.space_id)?;
    resolve_in_root(&root, &resource.path, resource.kind)?;
    Ok(ResolvedSpaceResourceDto {
        space_id: resource.space_id,
        space_kind,
        path: resource.path,
        kind: resource.kind,
    })
}

/// 列出 Space 内某个目录；`rel` 为空表示根目录。
pub fn list_entries(
    app: &AppHandle,
    space_id: &str,
    rel: &str,
) -> Result<Vec<SpaceEntryDto>, AppError> {
    let (root, _) = find_space_root(app, space_id)?;
    space_files::list_entries(&root, rel)
}

/// 读取文本文件用于只读预览；不写入、不创建笔记对象。
pub fn read_text(app: &AppHandle, space_id: &str, rel: &str) -> Result<String, AppError> {
    let (root, _) = find_space_root(app, space_id)?;
    space_files::read_text(&root, rel, MAX_PREVIEW_BYTES)
}

pub(crate) fn find_space_root(app: &AppHandle, space_id: &str) -> Result<(PathBuf, SpaceKind), AppError> {
    let registry = spaces::load(app)?;
    if let Some(space) = registry
        .spaces
        .iter()
        .find(|space| space.space_id == space_id)
    {
        return Ok((PathBuf::from(&space.path), space.kind));
    }
    for repo in repos::list(app)? {
        let identity = read_identity(Path::new(&repo.path));
        if identity.space_id.as_deref() == Some(space_id) {
            return Ok((PathBuf::from(&repo.path), SpaceKind::Notebook));
        }
    }
    Err(AppError::Space("未找到该 Space".into()))
}

/// 在 mount 内解析资源并校验类型；不存在的目标返回 TargetMissing。
pub(crate) fn resolve_in_root(
    root: &Path,
    rel: &str,
    kind: ResourceKind,
) -> Result<PathBuf, AppError> {
    let target = resolve_contained(root, rel)?;
    match kind {
        ResourceKind::File if target.is_file() => Ok(target),
        ResourceKind::Folder if target.is_dir() => Ok(target),
        ResourceKind::File => Err(AppError::Space("目标不是文件".into())),
        ResourceKind::Folder => Err(AppError::Space("目标不是目录".into())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn resolves_file_and_folder_with_matching_kind() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join("docs")).unwrap();
        fs::write(tmp.path().join("docs/a.md"), "x").unwrap();

        assert!(resolve_in_root(tmp.path(), "docs/a.md", ResourceKind::File).is_ok());
        assert!(resolve_in_root(tmp.path(), "docs", ResourceKind::Folder).is_ok());
        assert!(resolve_in_root(tmp.path(), "docs/a.md", ResourceKind::Folder).is_err());
        assert!(resolve_in_root(tmp.path(), "docs", ResourceKind::File).is_err());
    }

    #[test]
    fn missing_target_is_rejected() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(resolve_in_root(tmp.path(), "nope.md", ResourceKind::File).is_err());
    }
}
