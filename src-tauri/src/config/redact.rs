//! 错误消息脱敏：Token / API Key / Authorization / URL 凭据 / 用户目录不外泄。
//!
//! 仅保留字符串脱敏能力；本地日志文件功能已移除。

use std::sync::OnceLock;

use regex::Regex;

/// 错误文本脱敏：抹掉凭证，把用户目录替换为 `~`，其余结构保留以便定位问题。
pub fn redact(input: &str) -> String {
    let mut output = input.to_string();
    for (pattern, replacement) in redaction_rules() {
        output = pattern.replace_all(&output, *replacement).into_owned();
    }
    output
}

fn redaction_rules() -> &'static [(Regex, &'static str)] {
    static RULES: OnceLock<Vec<(Regex, &'static str)>> = OnceLock::new();
    RULES.get_or_init(|| {
        vec![
            (
                Regex::new(r"(?i)(authorization\s*[:=]\s*)(?:bearer\s+|token\s+)?\S+").unwrap(),
                "${1}***",
            ),
            (
                Regex::new(r"\bgitnote_mcp_[A-Za-z0-9_-]{20,}\b").unwrap(),
                "***",
            ),
            (
                Regex::new(r"(?i)\bbearer\s+[A-Za-z0-9._\-]+").unwrap(),
                "Bearer ***",
            ),
            (
                Regex::new(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b").unwrap(),
                "***",
            ),
            (
                Regex::new(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b").unwrap(),
                "***",
            ),
            (Regex::new(r"\bsk-[A-Za-z0-9_\-]{16,}\b").unwrap(), "***"),
            (
                Regex::new(r#"(?i)\b(api[_-]?key|token|password|secret)\b"?\s*[:=]\s*"?[^"\s,}]+"#)
                    .unwrap(),
                "${1}: ***",
            ),
            (
                Regex::new(r"https?://[^/\s:@]+(?::[^/\s@]*)?@").unwrap(),
                "https://***@",
            ),
            (Regex::new(r"/Users/[^/\s]+").unwrap(), "~"),
            (Regex::new(r"/home/[^/\s]+").unwrap(), "~"),
            (Regex::new(r"(?i)[A-Za-z]:\\Users\\[^\\\s]+").unwrap(), "~"),
        ]
    })
}

#[cfg(test)]
mod tests {
    use super::redact;

    #[test]
    fn redacts_github_tokens() {
        let output = redact("clone failed with ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789");
        assert!(!output.contains("ghp_"));
        assert!(output.contains("***"));
    }

    #[test]
    fn redacts_authorization_header() {
        assert_eq!(
            redact("Authorization: Bearer abc.def-123"),
            "Authorization: ***"
        );
        assert_eq!(
            redact("authorization=token ghp_secret"),
            "authorization=***"
        );
    }

    #[test]
    fn redacts_mcp_tokens() {
        let token = "gitnote_mcp_abcdefghijklmnopqrstuvwxyz0123456789";
        let output = redact(&format!("connect token={token}"));
        assert!(!output.contains("gitnote_mcp_abcdefghij"));
        assert!(output.contains("***"));
    }

    #[test]
    fn redacts_api_keys_and_secret_pairs() {
        let output = redact(r#"{"apiKey":"sk-1234567890abcdefghij"}"#);
        assert!(!output.contains("sk-1234567890abcdefghij"));
        assert_eq!(redact("token=secret_value"), "token: ***");
    }

    #[test]
    fn redacts_url_credentials() {
        assert_eq!(
            redact("https://user:pass@github.com/a/b.git"),
            "https://***@github.com/a/b.git"
        );
        assert_eq!(
            redact("https://ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789@github.com/a/b.git"),
            "https://***@github.com/a/b.git"
        );
    }

    #[test]
    fn redacts_user_home_paths() {
        assert_eq!(redact("/Users/jake/AI/GitNote/a.md"), "~/AI/GitNote/a.md");
        assert_eq!(redact("/home/alice/notes"), "~/notes");
        assert_eq!(redact(r"C:\Users\Alice\notes"), r"~\notes");
    }

    #[test]
    fn keeps_plain_text_untouched() {
        let text = "sync pull failed: connection reset";
        assert_eq!(redact(text), text);
    }
}
