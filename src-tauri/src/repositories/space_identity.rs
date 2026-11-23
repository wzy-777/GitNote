//! 仓库侧 Space 身份文件与安全路径解析。
//!
//! `.gitnote/space.json` 只保存 `schemaVersion` 与 `spaceId`，绝不写本机路径、远端地址
//! 或凭证。写入采用临时文件 + rename，解析失败一律视为 Invalid，不得退化为「缺失后
//! 重新分配」。路径解析在执行任何读取前做 canonical containment 检查。

use std::fs;
use std::io::Write;
use std::path::{Component, Path, PathBuf};

use crate::domain::error::AppError;
use crate::domain::path::normalize_rel;
use crate::domain::space::{
    is_valid_space_id, parse_space_identity, IdentitySlot, IdentityStatus, IDENTITY_REL_PATH,
};

/// 身份文件绝对路径。
pub fn identity_path(root: &Path) -> PathBuf {
    root.join(IDENTITY_REL_PATH)
}

/// 读取当前工作树身份。文件不存在为 Missing；读失败为 Unavailable；解析失败为 Invalid。
pub fn read_identity(root: &Path) -> IdentitySlot {
    let path = identity_path(root);
    match fs::symlink_metadata(&path) {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => IdentitySlot {
            status: IdentityStatus::Missing,
            space_id: None,
        },
        Err(_) => IdentitySlot {
            status: IdentityStatus::Unavailable,
            space_id: None,
        },
        Ok(meta) if meta.file_type().is_symlink() => IdentitySlot {
            status: IdentityStatus::Invalid,
            space_id: None,
        },
        Ok(_) => match fs::read_to_string(&path) {
            Err(_) => IdentitySlot {
                status: IdentityStatus::Unavailable,
                space_id: None,
            },
            Ok(source) => match parse_space_identity(&source) {
                Ok(file) => IdentitySlot {
                    status: IdentityStatus::Valid,
                    space_id: Some(file.space_id),
                },
                Err(_) => IdentitySlot {
                    status: IdentityStatus::Invalid,
                    space_id: None,
                },
            },
        },
    }
}

/// 原子写入身份文件：创建 `.gitnote/`，写临时文件后 rename 覆盖。
/// 调用方必须先获得用户对「分配新身份」的显式确认。
pub fn write_identity(root: &Path, space_id: &str) -> Result<(), AppError> {
    if !is_valid_space_id(space_id) {
        return Err(AppError::Space("Space ID 不合法，拒绝写入身份文件".into()));
    }
    let dir = root.join(".gitnote");
    fs::create_dir_all(&dir).map_err(|e| AppError::io_context("创建目录", &dir, e))?;
    let target = dir.join("space.json");
    let tmp = dir.join(format!(".space.json.tmp-{}", std::process::id()));
    let payload = format!(
        "{{\"schemaVersion\":1,\"spaceId\":\"{space_id}\"}}\n"
    );
    {
        let mut file =
            fs::File::create(&tmp).map_err(|e| AppError::io_context("写入临时身份文件", &tmp, e))?;
        file.write_all(payload.as_bytes())
            .map_err(|e| AppError::io_context("写入临时身份文件", &tmp, e))?;
        file.sync_all()
            .map_err(|e| AppError::io_context("同步临时身份文件", &tmp, e))?;
    }
    fs::rename(&tmp, &target).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        AppError::io_context("替换身份文件", &target, e)
    })
}

/// 校验仓库相对路径：拒绝空路径、绝对路径、盘符、`.` / `..`、反斜杠与控制字符。
pub fn validate_rel_path(rel: &str) -> Result<String, AppError> {
    let normalized = normalize_rel(rel);
    if normalized.is_empty() {
        return Err(AppError::Space("资源路径不能为空".into()));
    }
    if looks_like_windows_drive(&normalized) {
        return Err(AppError::Space("资源路径必须是仓库相对路径".into()));
    }
    let path = Path::new(&normalized);
    if path.is_absolute() {
        return Err(AppError::Space("资源路径必须是仓库相对路径".into()));
    }
    for component in path.components() {
        match component {
            Component::Normal(part) => {
                let part = part.to_string_lossy();
                if part.is_empty()
                    || part == "."
                    || part == ".."
                    || part.chars().any(char::is_control)
                {
                    return Err(AppError::Space("资源路径包含非法片段".into()));
                }
            }
            _ => return Err(AppError::Space("资源路径必须是仓库相对路径".into())),
        }
    }
    Ok(normalized)
}

/// Windows 盘符形式（`C:/...` 与 `C:foo`）在 Unix 上不会被 `Path::is_absolute` 识别，
/// 因此按 URI 契约显式拒绝，保证跨端口径一致。
fn looks_like_windows_drive(rel: &str) -> bool {
    let bytes = rel.as_bytes();
    bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':'
}

/// 在指定 mount 内解析相对路径，并做 canonical containment 检查。
/// 目标不存在返回 TargetMissing；符号链接越界或路径逃逸返回拒绝。
pub fn resolve_contained(root: &Path, rel: &str) -> Result<PathBuf, AppError> {
    let rel = validate_rel_path(rel)?;
    let candidate = root.join(&rel);
    if fs::symlink_metadata(&candidate).is_err() {
        return Err(AppError::Space(format!("TargetMissing: {rel}")));
    }
    let root_canon = root
        .canonicalize()
        .map_err(|e| AppError::io_context("解析 Space 根目录", root, e))?;
    let target_canon = candidate
        .canonicalize()
        .map_err(|e| AppError::io_context("解析资源路径", &candidate, e))?;
    if !target_canon.starts_with(&root_canon) {
        return Err(AppError::Space("资源路径越出 Space 根目录，已拒绝".into()));
    }
    Ok(target_canon)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::space::IDENTITY_SCHEMA_VERSION;

    #[test]
    fn missing_identity_is_missing_not_invalid() {
        let tmp = tempfile::tempdir().unwrap();
        let slot = read_identity(tmp.path());
        assert_eq!(slot.status, IdentityStatus::Missing);
        assert!(slot.space_id.is_none());
    }

    #[test]
    fn writes_and_reads_identity_atomically() {
        let tmp = tempfile::tempdir().unwrap();
        write_identity(tmp.path(), "01J00000000000000000000000").unwrap();
        let slot = read_identity(tmp.path());
        assert_eq!(slot.status, IdentityStatus::Valid);
        assert_eq!(slot.space_id.as_deref(), Some("01J00000000000000000000000"));
        assert!(!tmp
            .path()
            .join(".gitnote")
            .join(format!(".space.json.tmp-{}", std::process::id()))
            .exists());
        let saved: serde_json::Value = serde_json::from_str(
            &fs::read_to_string(identity_path(tmp.path())).unwrap(),
        )
        .unwrap();
        assert_eq!(saved["schemaVersion"], IDENTITY_SCHEMA_VERSION);
        assert_eq!(saved["spaceId"], "01J00000000000000000000000");
        assert_eq!(saved.as_object().unwrap().len(), 2, "只允许两个字段");
    }

    #[test]
    fn rejects_invalid_space_id_on_write() {
        let tmp = tempfile::tempdir().unwrap();
        assert!(write_identity(tmp.path(), "bad").is_err());
        assert!(!identity_path(tmp.path()).exists());
    }

    #[test]
    fn malformed_identity_is_invalid() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join(".gitnote")).unwrap();
        fs::write(identity_path(tmp.path()), "{\"schemaVersion\":2}").unwrap();
        assert_eq!(read_identity(tmp.path()).status, IdentityStatus::Invalid);
    }

    #[test]
    fn validates_relative_paths() {
        assert_eq!(validate_rel_path("docs/a.md").unwrap(), "docs/a.md");
        assert_eq!(validate_rel_path("docs\\a.md").unwrap(), "docs/a.md");
        for bad in ["", "../a", "a/../b", "/etc/passwd", "C:/x", "C:foo"] {
            assert!(validate_rel_path(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn containment_rejects_escape_and_missing() {
        let tmp = tempfile::tempdir().unwrap();
        fs::create_dir_all(tmp.path().join("docs")).unwrap();
        fs::write(tmp.path().join("docs/a.md"), "x").unwrap();
        assert!(resolve_contained(tmp.path(), "docs/a.md").is_ok());
        assert!(resolve_contained(tmp.path(), "docs/missing.md").is_err());
        assert!(resolve_contained(tmp.path(), "../../etc/passwd").is_err());
    }

    #[cfg(unix)]
    #[test]
    fn containment_rejects_symlink_escape() {
        use std::os::unix::fs::symlink;
        let tmp = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("secret.txt"), "x").unwrap();
        symlink(outside.path(), tmp.path().join("link")).unwrap();
        assert!(resolve_contained(tmp.path(), "link/secret.txt").is_err());
    }
}
