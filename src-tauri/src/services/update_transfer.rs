//! 更新包断点续传共享辅助：资产地址白名单、Range / Content-Range 解析、续传决策与进度节流。
//! 桌面端与移动端下载器共用这里的纯逻辑，保证两边对 206 / 200 / 416 的处理口径一致。

use url::Url;

use crate::domain::error::AppError;
use crate::domain::update::UpdateDownloadProgressDto;

/// 公开分发仓库的规范化路径前缀（按 host + path 校验）。
const GITHUB_PATH_PREFIX: &str = "/wzy-777/GitNote-Releases/releases/download/";
const GITEE_WEB_PATH_PREFIX: &str = "/Zhiyuan_WZY/GitNote-Releases/releases/";
const GITEE_API_PATH_PREFIX: &str =
    "/api/v5/repos/Zhiyuan_WZY/GitNote-Releases/releases/";
/// 总大小未知时，每新增这么多字节上报一次进度。
const UNKNOWN_TOTAL_REPORT_STEP: u64 = 256 * 1024;

fn invalid_url() -> AppError {
    AppError::UpdateDownload("更新包地址不在允许范围".into())
}

/// 拒绝点段、编码分隔符与反斜杠等混淆输入；随后只校验并使用解析器规范化后的 URL，
/// 保证「校验的地址」与「客户端实际请求的地址」完全一致，防止 `..` / `%2e%2e` 穿越出分发仓库。
fn reject_ambiguous_url(raw: &str) -> Result<(), AppError> {
    let lower = raw.to_ascii_lowercase();
    let encoded_traversal =
        lower.contains("%2e") || lower.contains("%2f") || lower.contains("%5c");
    let raw_path = raw.split(['?', '#']).next().unwrap_or(raw);
    let dot_segment = raw_path
        .split('/')
        .any(|segment| segment == "." || segment == "..");
    if raw.contains('\\') || encoded_traversal || dot_segment {
        return Err(invalid_url());
    }
    Ok(())
}

fn official_path_rest(url: &Url) -> Option<(&'static str, &str)> {
    let path = url.path();
    match url.host_str()? {
        "github.com" => path
            .strip_prefix(GITHUB_PATH_PREFIX)
            .filter(|rest| !rest.is_empty() && !rest.ends_with('/'))
            .map(|rest| ("github", rest)),
        "gitee.com" => path
            .strip_prefix(GITEE_WEB_PATH_PREFIX)
            .or_else(|| path.strip_prefix(GITEE_API_PATH_PREFIX))
            .filter(|rest| !rest.is_empty())
            .map(|rest| ("gitee", rest)),
        _ => None,
    }
}

fn gitee_rest_allowed(rest: &str, suffix: Option<&str>) -> bool {
    if let Some(download) = rest.strip_prefix("download/") {
        return !download.is_empty()
            && !download.ends_with('/')
            && suffix.is_none_or(|suffix| rest.ends_with(suffix));
    }
    if rest.starts_with("attach_files/") {
        return rest.ends_with("/download");
    }
    let Some((release_id, tail)) = rest.split_once('/') else {
        return false;
    };
    !release_id.is_empty()
        && release_id.bytes().all(|b| b.is_ascii_digit())
        && tail.starts_with("attach_files/")
        && tail.ends_with("/download")
}

/// 解析并规范化更新包地址：仅允许 HTTPS 官方分发仓库路径，拒绝用户信息、端口与编码穿越。
fn normalize_release_url(raw: &str, suffix: Option<&str>) -> Result<Url, AppError> {
    reject_ambiguous_url(raw)?;
    let mut parsed = Url::parse(raw).map_err(|_| invalid_url())?;
    if parsed.scheme() != "https"
        || parsed.port().is_some()
        || !parsed.username().is_empty()
        || parsed.password().is_some()
        || parsed.path().contains("//")
    {
        return Err(invalid_url());
    }
    let Some((source, rest)) = official_path_rest(&parsed) else {
        return Err(invalid_url());
    };
    let allowed = match source {
        "github" => suffix.is_none_or(|suffix| rest.ends_with(suffix)),
        _ => gitee_rest_allowed(rest, suffix),
    };
    if !allowed {
        return Err(invalid_url());
    }
    parsed.set_fragment(None);
    Ok(parsed)
}

/// 校验并返回规范化后的 APK 地址（调用方必须使用返回值发起请求）。
pub fn normalize_apk_url(raw: &str) -> Result<String, AppError> {
    normalize_release_url(raw, Some(".apk")).map(|url| url.to_string())
}

/// 校验并返回规范化后的 `.apk.sha256` 地址。
pub fn normalize_sha256_url(raw: &str) -> Result<String, AppError> {
    normalize_release_url(raw, Some(".apk.sha256")).map(|url| url.to_string())
}

/// 校验并返回规范化后的桌面端更新包地址（文件名随平台变化，不限制后缀）。
pub fn normalize_desktop_asset_url(raw: &str) -> Result<String, AppError> {
    normalize_release_url(raw, None).map(|url| url.to_string())
}

/// 版本号只许 `[0-9A-Za-z.-]`，防止拼接缓存文件名时注入路径分隔符穿越目录。
pub fn validate_version(version: &str) -> Result<(), AppError> {
    let valid = !version.is_empty()
        && version
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-');
    if valid {
        Ok(())
    } else {
        Err(AppError::UpdateDownload(format!("非法版本号: {version}")))
    }
}

/// 解析后的 `Content-Range: bytes <start>-<end>/<total|*>`。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContentRange {
    pub start: u64,
    pub end: u64,
    /// `bytes N-M/*` 时为 `None`。
    pub total: Option<u64>,
}

fn strip_bytes_unit(value: &str) -> Option<&str> {
    let (unit, rest) = value.trim().split_once(' ')?;
    unit.eq_ignore_ascii_case("bytes")
        .then(|| rest.trim())
}

/// 解析 `bytes <start>-<end>/<total|*>`；格式不合法或结束位置越界时返回 `None`。
pub fn parse_content_range(value: &str) -> Option<ContentRange> {
    let (range, total) = strip_bytes_unit(value)?.split_once('/')?;
    let (start, end) = range.split_once('-')?;
    let start: u64 = start.trim().parse().ok()?;
    let end: u64 = end.trim().parse().ok()?;
    if end < start {
        return None;
    }
    let total = match total.trim() {
        "*" => None,
        token => Some(token.parse::<u64>().ok()?),
    };
    if total.is_some_and(|total| end >= total) {
        return None;
    }
    Some(ContentRange { start, end, total })
}

/// 解析 416 响应中的 `bytes */<total>`，返回远端总大小。
pub fn parse_unsatisfied_total(value: &str) -> Option<u64> {
    let total = strip_bytes_unit(value)?.strip_prefix("*/")?;
    let total: u64 = total.trim().parse().ok()?;
    (total > 0).then_some(total)
}

/// 收到响应头后如何写入分片文件。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResumePlan {
    /// 206：从已有分片末尾继续追加。
    Append { total: Option<u64> },
    /// 200（服务端忽略 Range）：清空分片，把本次响应体当作完整内容从头写入。
    Restart { total: Option<u64> },
    /// 416 且分片长度已等于远端总大小：无需再下载，直接进入校验。
    AlreadyComplete,
    /// 206 范围头缺失 / 起点对不上，或 416 与本地分片对不上：分片不可信，删除后重新发起完整请求。
    Invalid,
}

/// 按 HTTP 状态与响应头决定续传动作：只有 206 且起点等于已有分片长度才追加。
pub fn plan_resume(
    status: u16,
    existing_len: u64,
    content_range: Option<&str>,
    content_length: Option<u64>,
) -> ResumePlan {
    match status {
        206 => match content_range.and_then(parse_content_range) {
            Some(range) if range.start == existing_len => ResumePlan::Append {
                total: range
                    .total
                    .or_else(|| content_length.map(|len| existing_len.saturating_add(len))),
            },
            _ => ResumePlan::Invalid,
        },
        200 => ResumePlan::Restart {
            total: content_length,
        },
        416 => match content_range.and_then(parse_unsatisfied_total) {
            Some(total) if existing_len == total => ResumePlan::AlreadyComplete,
            // 416 的响应体不是安装包内容：不能当整包写入，必须删分片后重新请求。
            _ => ResumePlan::Invalid,
        },
        _ => ResumePlan::Invalid,
    }
}

/// 单次下载尝试的结果。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AttemptOutcome {
    Complete,
    Cancelled,
}

/// 单次下载尝试的错误：分片不可信需删除重试 / 网络或 IO 错误 / 用户取消。
/// `progressed` 表示本次尝试是否确实写入了新字节（用于判断是否值得原地址续传重试，
/// 不能比较重试前后的分片长度：服务端忽略 Range 返回 200 时会先截断再重写）。
#[derive(Debug)]
pub enum AttemptError {
    StalePartial,
    Network { error: AppError, progressed: bool },
    Cancelled,
}

impl AttemptError {
    /// 尚未开始写分片就失败（连接 / 状态码 / 打开文件等），视为没有进展。
    pub fn network(error: AppError) -> Self {
        Self::Network {
            error,
            progressed: false,
        }
    }

    /// 流式写盘过程中失败；`progressed` 表示本次尝试是否已写入新字节。
    pub fn network_after(error: AppError, progressed: bool) -> Self {
        Self::Network { error, progressed }
    }
}

/// 响应体读完后，按已知总大小判断流是否完整。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StreamEnd {
    Complete,
    /// 少于预期总大小：连接提前结束，保留分片可续传。
    Incomplete,
    /// 多于预期总大小：分片不可信，删除后从头重试。
    Oversized,
}

pub fn classify_stream_end(received: u64, total: Option<u64>) -> StreamEnd {
    match total {
        Some(total) if received < total => StreamEnd::Incomplete,
        Some(total) if received > total => StreamEnd::Oversized,
        _ => StreamEnd::Complete,
    }
}

/// 已下载百分比；总大小未知或为 0 时返回 `None`。
pub fn percent_of(received: u64, total: u64) -> Option<u32> {
    (total > 0).then(|| (received.min(total).saturating_mul(100) / total) as u32)
}

/// 下载进度节流：首次、百分比变化（总大小已知）或每跨过固定字节数（总大小未知）才上报。
pub struct ProgressTracker {
    total: Option<u64>,
    last_percent: Option<u32>,
    last_reported: u64,
    reported: bool,
}

impl ProgressTracker {
    pub fn new(total: Option<u64>) -> Self {
        let total = total.filter(|total| *total > 0);
        Self {
            total,
            last_percent: None,
            last_reported: 0,
            reported: false,
        }
    }

    pub fn total(&self) -> Option<u64> {
        self.total
    }

    /// 依据当前已接收字节数决定是否上报进度；需要上报时返回 DTO。
    pub fn observe(&mut self, received: u64) -> Option<UpdateDownloadProgressDto> {
        let percent = self.total.and_then(|total| percent_of(received, total));
        let percent_changed = percent != self.last_percent;
        let step_reached =
            self.total.is_none() && received.saturating_sub(self.last_reported) >= UNKNOWN_TOTAL_REPORT_STEP;
        if self.reported && percent.is_some() && !percent_changed {
            return None;
        }
        if self.reported && percent.is_none() && !step_reached {
            return None;
        }
        self.reported = true;
        self.last_percent = percent;
        self.last_reported = received;
        Some(UpdateDownloadProgressDto {
            received_bytes: received,
            total_bytes: self.total,
            percent,
        })
    }
}

#[cfg(test)]
#[path = "update_transfer_tests.rs"]
mod update_transfer_tests;
