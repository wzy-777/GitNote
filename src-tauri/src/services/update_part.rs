//! 更新包未完成分片（`.part`）的路径与并发安全写入辅助。
//! 桌面端与移动端下载器共用：取消后立刻重下时，旧任务可能仍阻塞在网络读取里，
//! 所有打开 / 写入 / 删除都在共享互斥锁内完成，旧任务在锁内先确认取消标志再决定是否落盘。

use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use crate::domain::error::AppError;

/// 未完成分片路径：`<目录>/<最终文件名>.part`（按版本稳定命名，重试 / 重启后可续传）。
pub fn partial_path(dir: &Path, file_name: &str) -> PathBuf {
    dir.join(format!("{file_name}.part"))
}

/// 已有分片大小；不存在或不可读时视为 0。
pub fn partial_len(path: &Path) -> u64 {
    fs::metadata(path).map(|meta| meta.len()).unwrap_or(0)
}

/// 分片文件写入器：绑定路径、共享互斥锁与本次任务的取消标志。
pub struct PartWriter<'a> {
    path: &'a Path,
    lock: &'a Mutex<()>,
    cancel: &'a AtomicBool,
}

impl<'a> PartWriter<'a> {
    pub fn new(path: &'a Path, lock: &'a Mutex<()>, cancel: &'a AtomicBool) -> Self {
        Self { path, lock, cancel }
    }

    fn guard(&self) -> Result<std::sync::MutexGuard<'_, ()>, AppError> {
        self.lock
            .lock()
            .map_err(|_| AppError::Io("更新分片写入锁不可用".into()))
    }

    /// 本次任务是否已被取消（取消后的旧任务不得再写入 / 删除 / 重命名共享分片）。
    pub fn is_cancelled(&self) -> bool {
        self.cancel.load(Ordering::SeqCst)
    }

    /// 在锁内读取当前分片大小：等旧任务可能正在进行的写入结束后再返回，
    /// 拿到的偏移量可安全用于 Range 请求。
    pub fn snapshot_len(&self) -> Result<u64, AppError> {
        let _guard = self.guard()?;
        Ok(partial_len(self.path))
    }

    /// 在锁内截断并打开分片（从头写入）；返回 `None` 表示已取消，不得清空已有分片。
    pub fn open_truncate(&self) -> Result<Option<File>, AppError> {
        let _guard = self.guard()?;
        if self.cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        File::create(self.path)
            .map(Some)
            .map_err(|err| AppError::io_context("创建更新包文件失败", self.path, err))
    }

    /// 在锁内以追加方式打开已有分片；返回 `None` 表示已取消。
    pub fn open_append(&self) -> Result<Option<File>, AppError> {
        let _guard = self.guard()?;
        if self.cancel.load(Ordering::SeqCst) {
            return Ok(None);
        }
        OpenOptions::new()
            .append(true)
            .open(self.path)
            .map(Some)
            .map_err(|err| AppError::io_context("打开更新包分片失败", self.path, err))
    }

    /// 在锁内写入一段数据；返回 `Ok(false)` 表示任务已取消（不写入，保留此前分片）。
    pub fn write_chunk(&self, file: &mut File, bytes: &[u8]) -> Result<bool, AppError> {
        let _guard = self.guard()?;
        if self.cancel.load(Ordering::SeqCst) {
            return Ok(false);
        }
        file.write_all(bytes)
            .map_err(|err| AppError::io_context("写入更新包失败", self.path, err))?;
        Ok(true)
    }

    pub fn flush(&self, file: &mut File) -> Result<(), AppError> {
        let _guard = self.guard()?;
        file.flush()
            .map_err(|err| AppError::io_context("写入更新包失败", self.path, err))
    }

    /// 在锁内删除分片；返回 `Ok(false)` 表示任务已取消（旧任务不得删除共享分片），
    /// 删除失败（非「不存在」）向上返回 IO 错误，避免调用方误以为分片已清理而反复重试旧文件。
    pub fn remove(&self) -> Result<bool, AppError> {
        let _guard = self.guard()?;
        if self.cancel.load(Ordering::SeqCst) {
            return Ok(false);
        }
        match fs::remove_file(self.path) {
            Ok(()) => Ok(true),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(true),
            Err(err) => Err(AppError::io_context("删除更新包分片失败", self.path, err)),
        }
    }

    /// 在锁内把已完成分片重命名为最终文件；返回 `false` 表示任务已取消，不执行重命名。
    pub fn rename_to(&self, dest: &Path) -> Result<bool, AppError> {
        let _guard = self.guard()?;
        if self.cancel.load(Ordering::SeqCst) {
            return Ok(false);
        }
        fs::rename(self.path, dest)
            .map_err(|err| AppError::io_context("保存更新包失败", dest, err))?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writer_creates_appends_and_removes_under_lock() {
        let dir = tempfile::tempdir().unwrap();
        let path = partial_path(dir.path(), "gitnote-0.27.0.apk");
        assert_eq!(path, dir.path().join("gitnote-0.27.0.apk.part"));
        let lock = Mutex::new(());
        let cancel = AtomicBool::new(false);
        let writer = PartWriter::new(&path, &lock, &cancel);
        assert_eq!(writer.snapshot_len().unwrap(), 0);

        let mut file = writer.open_truncate().unwrap().unwrap();
        assert!(writer.write_chunk(&mut file, b"abc").unwrap());
        writer.flush(&mut file).unwrap();
        drop(file);

        assert_eq!(writer.snapshot_len().unwrap(), 3);
        let mut file = writer.open_append().unwrap().unwrap();
        assert!(writer.write_chunk(&mut file, b"def").unwrap());
        drop(file);
        assert_eq!(fs::read(&path).unwrap(), b"abcdef");

        cancel.store(true, Ordering::SeqCst);
        assert!(writer.open_append().unwrap().is_none(), "取消后不再打开分片");
        assert!(writer.open_truncate().unwrap().is_none(), "取消后不得清空分片");
        let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
        assert!(!writer.write_chunk(&mut file, b"zzz").unwrap(), "取消后不再落盘");
        drop(file);
        assert_eq!(writer.snapshot_len().unwrap(), 6, "已写入的分片保留");
        assert!(!writer.remove().unwrap(), "取消后的旧任务不得删除共享分片");
        let dest = dir.path().join("final.apk");
        assert!(!writer.rename_to(&dest).unwrap());
        assert!(path.exists());

        cancel.store(false, Ordering::SeqCst);
        assert!(writer.rename_to(&dest).unwrap());
        assert_eq!(fs::read(&dest).unwrap(), b"abcdef");
        assert!(!path.exists());
        fs::remove_file(&dest).unwrap();
        assert_eq!(partial_len(&path), 0);
    }

    #[test]
    fn remove_reports_non_not_found_errors() {
        let dir = tempfile::tempdir().unwrap();
        let blocked = dir.path().join("gitnote-0.27.0.apk.part");
        fs::create_dir(&blocked).unwrap();
        let lock = Mutex::new(());
        let cancel = AtomicBool::new(false);
        let writer = PartWriter::new(&blocked, &lock, &cancel);
        assert!(matches!(writer.remove(), Err(AppError::Io(_))), "目录不能按文件删除");
    }
}
