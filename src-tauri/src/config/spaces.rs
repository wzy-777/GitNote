//! 本机 Space Registry：记录可独立挂载的 Sync Folder 空间与活动空间。
//!
//! Registry 不是用户数据权威：损坏可重建，重建只依赖各仓库 `.gitnote/space.json`
//! 与用户重新绑定，不产生新身份。Notebook 仍由既有 `config::repos` 持有，避免阶段 1
//! 迁移现有仓库数据；`space_service` 在查询时把两者合并为统一视图。

use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use crate::domain::error::AppError;
use crate::domain::space::{is_valid_space_id, SpaceKind};

const REGISTRY_FILE: &str = "spaces.json";
const SCHEMA_VERSION: u32 = 1;

/// 一个 Sync Folder Space 的本机登记项。路径只存本机 Registry，不写入仓库或 URI。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpaceConfig {
    pub space_id: String,
    pub kind: SpaceKind,
    pub name: String,
    pub path: String,
    pub remote_url: Option<String>,
    pub added_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct SpacesFile {
    pub schema_version: u32,
    #[serde(default)]
    pub spaces: Vec<SpaceConfig>,
    #[serde(default)]
    pub active_space_id: Option<String>,
}

impl Default for SpacesFile {
    fn default() -> Self {
        Self {
            schema_version: SCHEMA_VERSION,
            spaces: Vec::new(),
            active_space_id: None,
        }
    }
}

fn registry_path(app: &AppHandle) -> Result<PathBuf, AppError> {
    let config_path = super::config_path(app)?;
    let dir = config_path
        .parent()
        .ok_or_else(|| AppError::Io("无法解析应用配置目录".into()))?;
    Ok(dir.join(REGISTRY_FILE))
}

pub(crate) fn load(app: &AppHandle) -> Result<SpacesFile, AppError> {
    let path = registry_path(app)?;
    if !path.is_file() {
        return Ok(SpacesFile::default());
    }
    let source = fs::read_to_string(&path)?;
    let file: SpacesFile = serde_json::from_str(&source)
        .map_err(|e| AppError::Space(format!("Space Registry 损坏，拒绝加载：{e}")))?;
    validate_file(&file)?;
    Ok(file)
}

pub(crate) fn save(app: &AppHandle, file: &SpacesFile) -> Result<(), AppError> {
    validate_file(file)?;
    let path = registry_path(app)?;
    let json = serde_json::to_string_pretty(file).map_err(|e| AppError::Io(e.to_string()))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| AppError::io_context("写入 Space Registry", &tmp, e))?;
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        AppError::io_context("替换 Space Registry", &path, e)
    })
}

pub(crate) fn find_by_id<'a>(file: &'a SpacesFile, space_id: &str) -> Option<&'a SpaceConfig> {
    file.spaces.iter().find(|space| space.space_id == space_id)
}

pub(crate) fn find_by_path<'a>(file: &'a SpacesFile, path: &str) -> Option<&'a SpaceConfig> {
    file.spaces.iter().find(|space| same_path(&space.path, path))
}

/// 登记或幂等更新一个 Space。同一路径已登记为其它 Space ID 时拒绝，必须显式移除后重建。
pub(crate) fn upsert(file: &mut SpacesFile, mut space: SpaceConfig) -> Result<SpaceConfig, AppError> {
    validate_space(&space)?;
    if let Some(existing) = find_by_path(file, &space.path) {
        if existing.space_id != space.space_id {
            return Err(AppError::Space(
                "该路径已登记为另一个 Space，请先移除旧登记再绑定".into(),
            ));
        }
        space.added_at = existing.added_at;
    }
    match file
        .spaces
        .iter_mut()
        .find(|existing| existing.space_id == space.space_id)
    {
        Some(existing) => *existing = space.clone(),
        None => file.spaces.push(space.clone()),
    }
    if file.active_space_id.is_none() {
        file.active_space_id = Some(space.space_id.clone());
    }
    Ok(space)
}

/// 移除登记；若移除的是活动空间，回退到剩余第一个。
pub(crate) fn remove(file: &mut SpacesFile, space_id: &str) -> Result<(), AppError> {
    let index = file
        .spaces
        .iter()
        .position(|space| space.space_id == space_id)
        .ok_or_else(|| AppError::Space("未找到该 Space".into()))?;
    file.spaces.remove(index);
    if file.active_space_id.as_deref() == Some(space_id) {
        file.active_space_id = file.spaces.first().map(|space| space.space_id.clone());
    }
    Ok(())
}

pub(crate) fn rename(file: &mut SpacesFile, space_id: &str, name: &str) -> Result<(), AppError> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::Space("Space 名称不能为空".into()));
    }
    let space = file
        .spaces
        .iter_mut()
        .find(|space| space.space_id == space_id)
        .ok_or_else(|| AppError::Space("未找到该 Space".into()))?;
    space.name = name.to_string();
    Ok(())
}

pub(crate) fn switch(file: &mut SpacesFile, space_id: &str) -> Result<(), AppError> {
    if find_by_id(file, space_id).is_none() {
        return Err(AppError::Space("未找到该 Space".into()));
    }
    file.active_space_id = Some(space_id.to_string());
    Ok(())
}

pub(crate) fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0)
}

fn validate_file(file: &SpacesFile) -> Result<(), AppError> {
    if file.schema_version != SCHEMA_VERSION {
        return Err(AppError::Space(format!(
            "不支持的 Space Registry 版本：{}",
            file.schema_version
        )));
    }
    for space in &file.spaces {
        validate_space(space)?;
    }
    if let Some(active) = &file.active_space_id {
        if find_by_id(file, active).is_none() {
            return Err(AppError::Space("活动 Space 不在 Registry 中".into()));
        }
    }
    Ok(())
}

fn validate_space(space: &SpaceConfig) -> Result<(), AppError> {
    if !is_valid_space_id(&space.space_id) {
        return Err(AppError::Space("Registry 中存在非法 Space ID".into()));
    }
    if space.name.trim().is_empty() || space.path.trim().is_empty() {
        return Err(AppError::Space("Space 名称与路径不能为空".into()));
    }
    Ok(())
}

fn same_path(left: &str, right: &str) -> bool {
    left.replace('\\', "/") == right.replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn space(id: &str, path: &str) -> SpaceConfig {
        SpaceConfig {
            space_id: id.to_string(),
            kind: SpaceKind::SyncFolder,
            name: "同步文件夹".into(),
            path: path.to_string(),
            remote_url: None,
            added_at: 1,
        }
    }

    #[test]
    fn first_registered_becomes_active() {
        let mut file = SpacesFile::default();
        upsert(&mut file, space("01J00000000000000000000000", "/a")).unwrap();
        assert_eq!(
            file.active_space_id.as_deref(),
            Some("01J00000000000000000000000")
        );
    }

    #[test]
    fn upsert_is_idempotent_by_id_and_preserves_added_at() {
        let mut file = SpacesFile::default();
        upsert(&mut file, space("01J00000000000000000000000", "/a")).unwrap();
        let mut updated = space("01J00000000000000000000000", "/a");
        updated.name = "改名".into();
        updated.added_at = 99;
        upsert(&mut file, updated).unwrap();
        assert_eq!(file.spaces.len(), 1);
        assert_eq!(file.spaces[0].name, "改名");
        assert_eq!(file.spaces[0].added_at, 1, "首次登记时间不可被覆盖");
    }

    #[test]
    fn same_path_different_id_is_rejected() {
        let mut file = SpacesFile::default();
        upsert(&mut file, space("01J00000000000000000000000", "/a")).unwrap();
        assert!(upsert(&mut file, space("01J00000000000000000000001", "/a")).is_err());
    }

    #[test]
    fn windows_and_posix_separators_compare_equal() {
        let mut file = SpacesFile::default();
        upsert(&mut file, space("01J00000000000000000000000", "/a\\b")).unwrap();
        assert!(upsert(&mut file, space("01J00000000000000000000000", "/a/b")).is_ok());
        assert_eq!(file.spaces.len(), 1);
    }

    #[test]
    fn remove_active_falls_back() {
        let mut file = SpacesFile::default();
        upsert(&mut file, space("01J00000000000000000000000", "/a")).unwrap();
        upsert(&mut file, space("01J00000000000000000000001", "/b")).unwrap();
        remove(&mut file, "01J00000000000000000000000").unwrap();
        assert_eq!(
            file.active_space_id.as_deref(),
            Some("01J00000000000000000000001")
        );
        remove(&mut file, "01J00000000000000000000001").unwrap();
        assert!(file.active_space_id.is_none());
    }

    #[test]
    fn switch_and_rename_validate_target() {
        let mut file = SpacesFile::default();
        upsert(&mut file, space("01J00000000000000000000000", "/a")).unwrap();
        switch(&mut file, "01J00000000000000000000000").unwrap();
        rename(&mut file, "01J00000000000000000000000", "资料").unwrap();
        assert_eq!(file.spaces[0].name, "资料");
        assert!(switch(&mut file, "01J00000000000000000000009").is_err());
        assert!(rename(&mut file, "01J00000000000000000000000", "  ").is_err());
    }

    #[test]
    fn validates_schema_and_active_id() {
        let mut file = SpacesFile::default();
        file.schema_version = 2;
        assert!(validate_file(&file).is_err());

        let mut file = SpacesFile::default();
        file.active_space_id = Some("01J00000000000000000000000".into());
        assert!(validate_file(&file).is_err());
    }
}
