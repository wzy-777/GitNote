//! 多空间用例：统一列表、Sync Folder 登记、身份分配与空间切换。
//!
//! 阶段 1 不迁移既有笔记仓库：Notebook 仍由 `config::repos` 持有，查询时合并展示。
//! 任何新身份都必须由用户显式确认后生成；分配只写 `.gitnote/space.json` 并做本地提交，
//! 不自动推送，也不改写已有 URI。

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::AppHandle;

use crate::config::{repos, spaces};
use crate::domain::error::AppError;
use crate::domain::space::{
    decide_space_identity, encode_space_id, is_valid_space_id, parse_space_identity, IdentitySlot,
    IdentityStatus, RegisterDecision, RegisterSpaceDto, RegistryObservation,
    SpaceIdentityDecision, SpaceIdentityObservation, SpaceInfoDto, SpaceKind, IDENTITY_REL_PATH,
};
use crate::repositories::git_backend::GitBackend;
use crate::repositories::space_identity::{read_identity, write_identity};
use crate::services::repo_service;

/// 统一 Space 列表：Notebook（既有仓库）+ Sync Folder（Space Registry）。
pub fn list_spaces(app: &AppHandle) -> Result<Vec<SpaceInfoDto>, AppError> {
    let registry = spaces::load(app)?;
    let active_repo_path = repos::active_path(app)?;
    let mut out = Vec::new();
    let mut repo_paths = Vec::new();
    for repo in repos::list(app)? {
        repo_paths.push(repo.path.clone());
        let identity = read_identity(Path::new(&repo.path));
        let space_id = identity.space_id.clone();
        out.push(SpaceInfoDto {
            id: space_id
                .clone()
                .unwrap_or_else(|| format!("repo:{}", repo.id)),
            space_id,
            kind: SpaceKind::Notebook,
            name: repo.name,
            remote_url: repo.remote_url,
            identity: identity.status,
            active: active_repo_path.as_deref() == Some(repo.path.as_str()),
        });
    }
    for space in &registry.spaces {
        if repo_paths.iter().any(|path| same_path(path, &space.path)) {
            continue;
        }
        out.push(SpaceInfoDto {
            id: space.space_id.clone(),
            space_id: Some(space.space_id.clone()),
            kind: space.kind,
            name: space.name.clone(),
            remote_url: space.remote_url.clone(),
            identity: read_identity(Path::new(&space.path)).status,
            active: registry.active_space_id.as_deref() == Some(space.space_id.as_str()),
        });
    }
    Ok(out)
}

/// 登记 Sync Folder。`confirm_assign=false` 时只返回 Assign 决策，不写任何身份文件。
pub fn register_sync_folder<B: GitBackend>(
    app: &AppHandle,
    backend: &B,
    path: &str,
    name: &str,
    confirm_assign: bool,
) -> Result<RegisterSpaceDto, AppError> {
    let root = canonical_git_root(backend, path)?;
    let mount = root.to_string_lossy().into_owned();
    if repos::list(app)?
        .iter()
        .any(|repo| same_path(&repo.path, &mount))
    {
        return Err(AppError::Space(
            "该路径已是笔记仓库；笔记空间请在笔记工作区打开".into(),
        ));
    }
    let mut registry = spaces::load(app)?;
    let identity = read_identity(&root);
    let tracked = tracked_identity(backend, &mount, &identity)?;
    let remote = remote_identity(backend, &mount);
    let decision = decide_space_identity(&observation(
        &registry, &root, &identity, tracked, remote,
    ));
    match decision {
        SpaceIdentityDecision::Assign => {
            assign_new_identity(app, backend, &mut registry, &root, name, &mount, confirm_assign)
        }
        SpaceIdentityDecision::Bind { space_id } => {
            upsert_registry(app, &mut registry, &space_id, &root, name, &mount)?;
            Ok(RegisterSpaceDto {
                space_id: Some(space_id),
                decision: RegisterDecision::Bind,
                committed: None,
            })
        }
        SpaceIdentityDecision::Idempotent => {
            let space_id = identity
                .space_id
                .clone()
                .ok_or_else(|| AppError::Space("身份文件缺少 Space ID".into()))?;
            upsert_registry(app, &mut registry, &space_id, &root, name, &mount)?;
            Ok(RegisterSpaceDto {
                space_id: Some(space_id),
                decision: RegisterDecision::Idempotent,
                committed: None,
            })
        }
        other => Err(decision_error(&other)),
    }
}

fn assign_new_identity<B: GitBackend>(
    app: &AppHandle,
    backend: &B,
    registry: &mut spaces::SpacesFile,
    root: &Path,
    name: &str,
    path: &str,
    confirm_assign: bool,
) -> Result<RegisterSpaceDto, AppError> {
    if !confirm_assign {
        return Ok(RegisterSpaceDto {
            space_id: None,
            decision: RegisterDecision::Assign,
            committed: None,
        });
    }
    let space_id = generate_space_id()?;
    write_identity(root, &space_id)?;
    let commit = backend.commit_paths(path, "chore: assign space id", &[IDENTITY_REL_PATH.into()]);
    let committed = match commit {
        Ok(commit) => commit,
        Err(error) => {
            // 提交失败回滚半成品身份，下一次登记可完整重试。
            let _ = std::fs::remove_file(root.join(IDENTITY_REL_PATH));
            return Err(error);
        }
    };
    upsert_registry(app, registry, &space_id, root, name, path)?;
    Ok(RegisterSpaceDto {
        space_id: Some(space_id),
        decision: RegisterDecision::Assign,
        committed,
    })
}

fn upsert_registry(
    app: &AppHandle,
    registry: &mut spaces::SpacesFile,
    space_id: &str,
    root: &Path,
    name: &str,
    path: &str,
) -> Result<(), AppError> {
    let display_name = display_name(name, root);
    spaces::upsert(
        registry,
        spaces::SpaceConfig {
            space_id: space_id.to_string(),
            kind: SpaceKind::SyncFolder,
            name: display_name,
            path: path.to_string(),
            remote_url: None,
            added_at: spaces::now_secs(),
        },
    )?;
    spaces::save(app, registry)
}

/// 移除 Space 登记；Notebook 必须走既有仓库管理，避免两套注册表分叉。
pub fn remove_space(app: &AppHandle, id: &str) -> Result<(), AppError> {
    if let Some(repo_id) = id.strip_prefix("repo:") {
        let _ = repo_id;
        return Err(AppError::Space(
            "笔记仓库请在「设置 → 仓库」中移除".into(),
        ));
    }
    let mut registry = spaces::load(app)?;
    spaces::remove(&mut registry, id)?;
    spaces::save(app, &registry)
}

pub fn rename_space(app: &AppHandle, id: &str, name: &str) -> Result<(), AppError> {
    if let Some(repo_id) = id.strip_prefix("repo:") {
        return repos::rename(app, repo_id, name);
    }
    let mut registry = spaces::load(app)?;
    spaces::rename(&mut registry, id, name)?;
    spaces::save(app, &registry)
}

/// 切换活动空间。Notebook 返回新的活动仓库路径（供前端会话切换）；
/// Sync Folder 只更新 Registry 活动项并返回 None，本机路径不进入前端状态。
pub fn switch_space(app: &AppHandle, id: &str) -> Result<Option<String>, AppError> {
    if let Some(repo_id) = id.strip_prefix("repo:") {
        return repos::switch_to(app, repo_id).map(Some);
    }
    let mut registry = spaces::load(app)?;
    spaces::switch(&mut registry, id)?;
    spaces::save(app, &registry)?;
    Ok(None)
}

/// 生成 ULID 文本形式的 Space ID：48 位毫秒时间戳 + 80 位随机。
pub(crate) fn generate_space_id() -> Result<String, AppError> {
    let mut bytes = [0u8; 16];
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|e| AppError::Io(format!("系统时间不可用: {e}")))?
        .as_millis() as u64;
    bytes[..6].copy_from_slice(&millis.to_be_bytes()[2..]);
    getrandom::getrandom(&mut bytes[6..])
        .map_err(|e| AppError::Io(format!("生成 Space ID 失败: {e}")))?;
    let id = encode_space_id(bytes);
    if !is_valid_space_id(&id) {
        return Err(AppError::Space("生成的 Space ID 不合法".into()));
    }
    Ok(id)
}

fn canonical_git_root<B: GitBackend>(backend: &B, path: &str) -> Result<PathBuf, AppError> {
    let root = Path::new(path);
    if !root.is_dir() {
        return Err(AppError::Space("目标路径不存在或不是目录".into()));
    }
    if !backend.is_git_repo(path)? {
        return Err(AppError::Space("目标路径不是可用的 Git 仓库".into()));
    }
    root.canonicalize()
        .map_err(|e| AppError::io_context("解析 Space 路径", root, e))
}

fn tracked_identity<B: GitBackend>(
    backend: &B,
    path: &str,
    identity: &IdentitySlot,
) -> Result<Option<bool>, AppError> {
    if identity.status == IdentityStatus::Valid {
        backend.is_path_tracked(path, IDENTITY_REL_PATH).map(Some)
    } else {
        Ok(None)
    }
}

/// 读取 `origin` 默认分支上的身份。读不到不等于可以重新分配：
/// 损坏映射为 Invalid，读取失败映射为 Unavailable，二者都会阻止新身份生成。
fn remote_identity<B: GitBackend>(backend: &B, path: &str) -> IdentitySlot {
    match backend.read_remote_file(path, IDENTITY_REL_PATH) {
        Ok(None) => IdentitySlot {
            status: IdentityStatus::Missing,
            space_id: None,
        },
        Ok(Some(source)) => match parse_space_identity(&source) {
            Ok(file) => IdentitySlot {
                status: IdentityStatus::Valid,
                space_id: Some(file.space_id),
            },
            Err(_) => IdentitySlot {
                status: IdentityStatus::Invalid,
                space_id: None,
            },
        },
        Err(_) => IdentitySlot {
            status: IdentityStatus::Unavailable,
            space_id: None,
        },
    }
}

fn observation(
    registry: &spaces::SpacesFile,
    root: &Path,
    identity: &IdentitySlot,
    tracked: Option<bool>,
    remote: IdentitySlot,
) -> SpaceIdentityObservation {
    let path = root.to_string_lossy();
    let active = registry
        .spaces
        .iter()
        .find(|space| same_path(&space.path, &path))
        .map(|space| space.space_id.clone());
    let same_id_other = identity
        .space_id
        .as_ref()
        .map(|id| {
            registry
                .spaces
                .iter()
                .filter(|space| &space.space_id == id && !same_path(&space.path, &path))
                .map(|space| space.path.clone())
                .collect()
        })
        .unwrap_or_default();
    SpaceIdentityObservation {
        target_exists: true,
        worktree: identity.clone(),
        remote,
        registry: RegistryObservation {
            active_mount_space_id: active,
            same_id_other_active_mounts: same_id_other,
        },
        space_json_tracked: tracked,
        remote_fingerprint_matches: None,
        copy_confirmed: false,
        remote_isolated: false,
    }
}

fn decision_error(decision: &SpaceIdentityDecision) -> AppError {
    let reason = match decision {
        SpaceIdentityDecision::TargetMissing => "目标路径不存在".to_string(),
        SpaceIdentityDecision::IdentityInvalid => {
            "`.gitnote/space.json` 已损坏或版本不受支持，请先修复身份文件".to_string()
        }
        SpaceIdentityDecision::IdentityNotTracked => {
            "身份文件存在但未被 Git 跟踪，请先提交 `.gitnote/space.json`".to_string()
        }
        SpaceIdentityDecision::DuplicateSpaceId { .. } => {
            "同一 Space ID 已挂载在另一路径，请先隔离副本或移除旧登记".to_string()
        }
        SpaceIdentityDecision::IdentityConflict => {
            "本地与远端 Space 身份不一致，请按复制/迁移流程显式处理".to_string()
        }
        SpaceIdentityDecision::CopyRequiresIsolation => {
            "副本尚未与源空间远端隔离，禁止写入新身份".to_string()
        }
        SpaceIdentityDecision::PullThenBind => "远端已有身份，请先拉取后再绑定".to_string(),
        SpaceIdentityDecision::IdentityUnavailable => "Space 身份当前不可读取".to_string(),
        _ => "Space 身份决策失败".to_string(),
    };
    AppError::Space(reason)
}

fn display_name(name: &str, root: &Path) -> String {
    let name = name.trim();
    if !name.is_empty() {
        return name.to_string();
    }
    repo_service::derive_name(&root.to_string_lossy())
}

fn same_path(left: &str, right: &str) -> bool {
    left.replace('\\', "/") == right.replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn generated_ids_are_valid_and_unique() {
        let first = generate_space_id().unwrap();
        let second = generate_space_id().unwrap();
        assert!(is_valid_space_id(&first));
        assert!(is_valid_space_id(&second));
        assert_ne!(first, second);
    }

    #[test]
    fn display_name_falls_back_to_path_segment() {
        assert_eq!(display_name(" 资料 ", Path::new("/x/y")), "资料");
        assert_eq!(display_name("", Path::new("/x/资料")), "资料");
    }

    #[test]
    fn remote_identity_is_read_before_assigning() {
        use crate::repositories::git_backend::MockGitBackend;

        let missing = remote_identity(&MockGitBackend::default(), "/repo");
        assert_eq!(missing.status, IdentityStatus::Missing);

        let valid = remote_identity(
            &MockGitBackend {
                remote_space_json: Some(
                    r#"{"schemaVersion":1,"spaceId":"01J00000000000000000000000"}"#.into(),
                ),
                ..Default::default()
            },
            "/repo",
        );
        assert_eq!(valid.status, IdentityStatus::Valid);
        assert_eq!(valid.space_id.as_deref(), Some("01J00000000000000000000000"));

        let invalid = remote_identity(
            &MockGitBackend {
                remote_space_json: Some("not json".into()),
                ..Default::default()
            },
            "/repo",
        );
        assert_eq!(invalid.status, IdentityStatus::Invalid);
    }

    #[test]
    fn observation_reports_duplicate_mount() {
        let mut registry = spaces::SpacesFile::default();
        registry.spaces.push(spaces::SpaceConfig {
            space_id: "01J00000000000000000000000".into(),
            kind: SpaceKind::SyncFolder,
            name: "a".into(),
            path: "/other".into(),
            remote_url: None,
            added_at: 1,
        });
        let identity = IdentitySlot {
            status: IdentityStatus::Valid,
            space_id: Some("01J00000000000000000000000".into()),
        };
        let observed = observation(
            &registry,
            Path::new("/current"),
            &identity,
            Some(true),
            IdentitySlot {
                status: IdentityStatus::Missing,
                space_id: None,
            },
        );
        assert_eq!(
            observed.registry.same_id_other_active_mounts,
            vec!["/other".to_string()]
        );
    }
}
