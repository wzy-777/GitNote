//! 回收站清单读写。`manifest.json` 随 Git 同步，属于不可信内容；
//! 读取时归一化历史 Windows 路径，写入保持 `/` 分隔。

use std::fs;
use std::path::Path;

use crate::domain::error::AppError;
use crate::domain::path::normalize_rel;
use crate::domain::trash::TrashItem;

/// 回收站目录（隐藏 → 搜索/wiki/文件树自动忽略，Git 版本化随仓库同步）。
pub const TRASH_DIR: &str = ".trash";
pub(super) const MANIFEST: &str = ".trash/manifest.json";

pub(super) fn read_manifest(root: &Path) -> Result<Vec<TrashItem>, AppError> {
    let path = root.join(MANIFEST);
    if !path.is_file() {
        return Ok(Vec::new());
    }
    let raw = fs::read_to_string(&path)
        .map_err(|err| AppError::io_context("读取回收站清单失败", &path, err))?;
    let mut items: Vec<TrashItem> =
        serde_json::from_str(&raw).map_err(|e| AppError::Io(e.to_string()))?;
    // 兼容旧 Windows 清单：历史数据可能把 `sub/b.md` 写成 `sub\b.md`。
    for item in &mut items {
        item.path = normalize_rel(&item.path);
    }
    Ok(items)
}

pub(super) fn write_manifest(root: &Path, items: &[TrashItem]) -> Result<(), AppError> {
    let dir = root.join(TRASH_DIR);
    fs::create_dir_all(&dir)
        .map_err(|err| AppError::io_context("创建回收站目录失败", &dir, err))?;
    let raw = serde_json::to_string_pretty(items).map_err(|e| AppError::Io(e.to_string()))?;
    let path = root.join(MANIFEST);
    fs::write(&path, raw).map_err(|err| AppError::io_context("写入回收站清单失败", &path, err))
}
