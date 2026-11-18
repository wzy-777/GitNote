//! 回收站条目 id 生成：秒级时间戳 + 路径哈希（可读、可定位来源）+ 随机分量。
//! 随机分量保证同秒同路径二次删除不再互相覆盖正文与清单条目。

use std::time::{SystemTime, UNIX_EPOCH};

pub(super) fn new_id(path: &str) -> String {
    let secs = now_secs();
    format!(
        "{secs}-{hash:016x}-{random:08x}",
        hash = fnv1a(path),
        random = random_u32()
    )
}

fn random_u32() -> u32 {
    let mut bytes = [0u8; 4];
    match getrandom::getrandom(&mut bytes) {
        Ok(()) => u32::from_le_bytes(bytes),
        // 兜底：纳秒时间戳低位，仍比纯秒级时间戳难碰撞
        Err(_) => SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.subsec_nanos())
            .unwrap_or(0),
    }
}

pub(super) fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn fnv1a(text: &str) -> u64 {
    let mut hash = 0xcbf2_9ce4_8422_2325u64;
    for byte in text.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}
