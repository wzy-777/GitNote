//! 多空间领域模型：Space 类型、身份文件、身份决策与 URI 资源类型。
//!
//! 阶段 1 只冻结与运行时无关的规则：Space ID 语法与生成编码、`.gitnote/space.json`
//! 的解析约束、以及 Registry/Router 必须复用的身份决策纯函数。文件 IO、Git 提交与
//! 注册表持久化分别位于 repositories / services / config 层。

use serde::{Deserialize, Serialize};

/// Space ID 固定 26 位大写 Crockford Base32（ULID 文本形式）。
pub const SPACE_ID_LEN: usize = 26;

/// `.gitnote/space.json` 当前唯一受支持的 schema 版本。
pub const IDENTITY_SCHEMA_VERSION: u32 = 1;

/// 仓库侧身份文件相对仓库根目录的固定路径。
pub const IDENTITY_REL_PATH: &str = ".gitnote/space.json";

/// Crockford Base32 字母表：排除 I / L / O / U，避免与 1 / 0 混淆。
const CROCKFORD: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/// Space 的两种一等形态。Notebook 承载笔记语义，Sync Folder 只做普通 Git 文件空间。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SpaceKind {
    Notebook,
    SyncFolder,
}

/// 身份观测状态；与 TS `IdentityStatus` 及共享 fixture 保持同一口径。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IdentityStatus {
    Valid,
    Missing,
    Invalid,
    Unavailable,
}

/// 工作树或远端某一侧的身份观测结果。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IdentitySlot {
    pub status: IdentityStatus,
    pub space_id: Option<String>,
}

/// 本机 Registry 的观测结果。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegistryObservation {
    pub active_mount_space_id: Option<String>,
    pub same_id_other_active_mounts: Vec<String>,
}

/// Registry/Router 的输入观测；字段名与 `tests/fixtures/space-identity.json` 一致。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceIdentityObservation {
    pub target_exists: bool,
    pub worktree: IdentitySlot,
    pub remote: IdentitySlot,
    pub registry: RegistryObservation,
    pub space_json_tracked: Option<bool>,
    pub remote_fingerprint_matches: Option<bool>,
    pub copy_confirmed: bool,
    pub remote_isolated: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DuplicateReason {
    Mount,
    Remote,
}

/// 身份决策结果；serde 表示必须与 TS `SpaceIdentityDecision` 及共享 fixture 一致。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum SpaceIdentityDecision {
    TargetMissing,
    IdentityInvalid,
    CopyRequiresIsolation,
    IdentityConflict,
    Idempotent,
    #[serde(rename_all = "camelCase")]
    DuplicateSpaceId { reason: DuplicateReason },
    IdentityNotTracked,
    IdentityUnavailable,
    PullThenBind,
    #[serde(rename_all = "camelCase")]
    Bind { space_id: String },
    Assign,
}

/// 是否为合法 Space ID：26 位大写 Crockford Base32。
pub fn is_valid_space_id(value: &str) -> bool {
    value.len() == SPACE_ID_LEN && value.bytes().all(|byte| CROCKFORD.contains(&byte))
}

/// 把 16 字节身份编码为 26 位 Crockford Base32（ULID 文本形式，最高 2 位补零）。
///
/// 纯函数，便于单测；随机与时间戳来源在 Service 层组装。
pub fn encode_space_id(bytes: [u8; 16]) -> String {
    let value = u128::from_be_bytes(bytes);
    let mut out = String::with_capacity(SPACE_ID_LEN);
    for index in 0..SPACE_ID_LEN {
        // 130 个输出位中最高 2 位固定为零，因此第一个 5 位组只取 3 个有效位。
        let shift = 125 - 5 * index;
        out.push(CROCKFORD[((value >> shift) & 0b11111) as usize] as char);
    }
    out
}

/// 仓库侧身份文件的完整内容（写盘时只允许这两个字段）。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceIdentityFile {
    pub schema_version: u32,
    pub space_id: String,
}

/// 身份文件解析失败：malformed / 未知版本 / 非法 ID 一律为 Invalid，不得退化为缺失。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct IdentityInvalid;

/// 严格解析 `.gitnote/space.json` 内容。
pub fn parse_space_identity(source: &str) -> Result<SpaceIdentityFile, IdentityInvalid> {
    let file: SpaceIdentityFile = serde_json::from_str(source).map_err(|_| IdentityInvalid)?;
    if file.schema_version != IDENTITY_SCHEMA_VERSION || !is_valid_space_id(&file.space_id) {
        return Err(IdentityInvalid);
    }
    Ok(file)
}

/// 统一 Space 列表项：Notebook 来自既有仓库注册表，Sync Folder 来自 Space Registry。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceInfoDto {
    /// 稳定句柄：有身份时为 spaceId，旧笔记仓库尚未分配身份时用 `repo:<repoId>`。
    pub id: String,
    pub space_id: Option<String>,
    pub kind: SpaceKind,
    pub name: String,
    pub remote_url: Option<String>,
    pub identity: IdentityStatus,
    pub active: bool,
}

/// 登记结果的决策类型；与身份决策函数保持一致。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum RegisterDecision {
    /// 已有合法身份，登记/更新 Registry。
    Bind,
    /// 同一 mount 已登记，幂等返回。
    Idempotent,
    /// 需要用户显式确认后才能分配新身份并写入 `.gitnote/space.json`。
    Assign,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterSpaceDto {
    pub space_id: Option<String>,
    pub decision: RegisterDecision,
    /// 身份写入后产生的本地提交；未分配或无需提交时为 None（不自动推送）。
    pub committed: Option<String>,
}

/// URI 解析结果：只返回逻辑资源，不回传本机绝对路径。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolvedSpaceResourceDto {
    pub space_id: String,
    pub space_kind: SpaceKind,
    pub path: String,
    pub kind: crate::domain::space_uri::ResourceKind,
}

/// 身份决策：顺序即安全优先级，任何「缺失」都不得在远端或 Registry 已持有身份时重新生成。
pub fn decide_space_identity(observation: &SpaceIdentityObservation) -> SpaceIdentityDecision {
    if !observation.target_exists {
        return SpaceIdentityDecision::TargetMissing;
    }
    if has_invalid_status(observation) {
        return SpaceIdentityDecision::IdentityInvalid;
    }
    if observation.copy_confirmed && !observation.remote_isolated {
        return SpaceIdentityDecision::CopyRequiresIsolation;
    }

    match (&observation.worktree.status, &observation.worktree.space_id) {
        (IdentityStatus::Valid, Some(space_id)) => {
            decide_with_worktree_identity(observation, space_id)
        }
        (IdentityStatus::Missing, _) => decide_without_worktree_identity(observation),
        _ => SpaceIdentityDecision::IdentityUnavailable,
    }
}

fn has_invalid_status(observation: &SpaceIdentityObservation) -> bool {
    observation.worktree.status == IdentityStatus::Invalid
        || observation.remote.status == IdentityStatus::Invalid
}

fn decide_without_worktree_identity(
    observation: &SpaceIdentityObservation,
) -> SpaceIdentityDecision {
    if observation.remote.status == IdentityStatus::Valid && observation.remote.space_id.is_some() {
        return SpaceIdentityDecision::PullThenBind;
    }
    if observation.remote.status == IdentityStatus::Unavailable {
        return SpaceIdentityDecision::IdentityUnavailable;
    }
    if observation.registry.active_mount_space_id.is_some() {
        return SpaceIdentityDecision::IdentityUnavailable;
    }
    if observation.space_json_tracked == Some(false) {
        return SpaceIdentityDecision::IdentityNotTracked;
    }
    SpaceIdentityDecision::Assign
}

fn decide_with_worktree_identity(
    observation: &SpaceIdentityObservation,
    space_id: &str,
) -> SpaceIdentityDecision {
    if let (IdentityStatus::Valid, Some(remote_id)) =
        (&observation.remote.status, &observation.remote.space_id)
    {
        if remote_id != space_id {
            return SpaceIdentityDecision::IdentityConflict;
        }
    }
    if observation.registry.active_mount_space_id.as_deref() == Some(space_id)
        && observation.registry.same_id_other_active_mounts.is_empty()
    {
        return SpaceIdentityDecision::Idempotent;
    }
    if !observation.registry.same_id_other_active_mounts.is_empty() {
        return SpaceIdentityDecision::DuplicateSpaceId {
            reason: if observation.remote_fingerprint_matches == Some(false) {
                DuplicateReason::Remote
            } else {
                DuplicateReason::Mount
            },
        };
    }
    if observation.space_json_tracked == Some(false) {
        return SpaceIdentityDecision::IdentityNotTracked;
    }
    SpaceIdentityDecision::Bind {
        space_id: space_id.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[derive(Deserialize)]
    struct Fixture {
        name: String,
        observation: SpaceIdentityObservation,
        expected: SpaceIdentityDecision,
    }

    #[test]
    fn encodes_known_ulid_vector() {
        // ULID 规范示例：00000000000000000000000000 对应全零。
        assert_eq!(encode_space_id([0u8; 16]), "00000000000000000000000000");
        // 0x01 填充到最低字节。
        let mut bytes = [0u8; 16];
        bytes[15] = 1;
        assert_eq!(encode_space_id(bytes), "00000000000000000000000001");
        // 最高允许值（130 位中的 128 位全 1）以 7 开头，排除 I/L/O/U。
        assert_eq!(
            encode_space_id([0xFF; 16]),
            "7ZZZZZZZZZZZZZZZZZZZZZZZZZ"
        );
    }

    #[test]
    fn generated_shape_is_valid() {
        let id = encode_space_id([0x12; 16]);
        assert_eq!(id.len(), SPACE_ID_LEN);
        assert!(is_valid_space_id(&id));
        assert!(!is_valid_space_id(&id.to_lowercase()), "必须拒绝小写");
        assert!(!is_valid_space_id("01J0000000000000000000000I"), "I 不合法");
        assert!(!is_valid_space_id("01J0000000000000000000000L"), "L 不合法");
        assert!(!is_valid_space_id("01J0000000000000000000000O"), "O 不合法");
        assert!(!is_valid_space_id("01J0000000000000000000000U"), "U 不合法");
        assert!(!is_valid_space_id("short"));
    }

    #[test]
    fn parses_identity_strictly() {
        let valid = r#"{"schemaVersion":1,"spaceId":"01J00000000000000000000000"}"#;
        assert_eq!(
            parse_space_identity(valid).unwrap().space_id,
            "01J00000000000000000000000"
        );
        for broken in [
            "not json",
            r#"{"schemaVersion":2,"spaceId":"01J00000000000000000000000"}"#,
            r#"{"schemaVersion":1,"spaceId":"bad"}"#,
            r#"{"schemaVersion":1}"#,
        ] {
            assert_eq!(parse_space_identity(broken), Err(IdentityInvalid), "{broken}");
        }
    }

    #[test]
    fn shared_identity_fixtures_match_decisions() {
        let fixtures: Vec<Fixture> =
            serde_json::from_str(include_str!("../../../tests/fixtures/space-identity.json"))
                .unwrap();
        assert_eq!(fixtures.len(), 14, "共享身份场景数量变化需同步 ADR");
        for fixture in fixtures {
            assert_eq!(
                decide_space_identity(&fixture.observation),
                fixture.expected,
                "{}",
                fixture.name
            );
        }
    }
}
