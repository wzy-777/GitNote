//! 更新下载槽位与取消状态：同时只允许一个下载任务，并按请求 ID 精确取消。

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use crate::domain::error::AppError;

/// 取消命令先于下载命令进入槽位的竞态窗口很小，记录最近若干个待取消请求 ID 即可，
/// 避免无界增长。
const MAX_PENDING_CANCELS: usize = 16;

struct ActiveDownload {
    request_id: Option<String>,
    cancel: Arc<AtomicBool>,
}

#[derive(Default)]
struct Inner {
    current: Option<ActiveDownload>,
    pending_cancel: VecDeque<String>,
}

/// 当前进行中的下载取消标志与共享分片写入锁。
/// 必须走 acquire/release：无条件覆盖会让并发下载共享同一 updates 目录时互相
/// 删 .part 文件、并清掉对方的取消标志。
/// `io_lock` 供分片写入器在取消后立刻重入时序列化新旧任务对同一 `.part` 的访问。
pub struct UpdateDownloadState {
    inner: Mutex<Inner>,
    io_lock: Arc<Mutex<()>>,
}

impl Default for UpdateDownloadState {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner::default()),
            io_lock: Arc::new(Mutex::new(())),
        }
    }
}

impl UpdateDownloadState {
    /// 抢占下载槽位并返回取消标志；已有未取消的下载进行中时拒绝重入（UPDATE_7004）。
    ///
    /// 上一任务已被取消时放行：取消是异步的，旧任务可能仍卡在不可中断的连接 / 读取里，
    /// 不该继续占着槽位让用户点了取消就重下不了（分片写入锁保证新旧任务不会同时写同一分片）。
    /// 若取消命令先于本任务到达（`request_id` 命中待取消记录），返回的取消标志直接为 true。
    pub(crate) fn acquire(&self, request_id: Option<String>) -> Result<Arc<AtomicBool>, AppError> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| AppError::Io("更新下载状态锁不可用".into()))?;
        if let Some(active) = inner.current.as_ref() {
            if !active.cancel.load(Ordering::SeqCst) {
                return Err(AppError::UpdateBusy(
                    "已有下载任务进行中，请稍后再试".into(),
                ));
            }
        }
        let already_cancelled = request_id.as_ref().is_some_and(|id| {
            inner
                .pending_cancel
                .iter()
                .position(|pending| pending == id)
                .is_some_and(|index| {
                    inner.pending_cancel.remove(index);
                    true
                })
        });
        let flag = Arc::new(AtomicBool::new(already_cancelled));
        inner.current = Some(ActiveDownload {
            request_id,
            cancel: flag.clone(),
        });
        Ok(flag)
    }

    /// 任务结束释放槽位：只有槽位里仍是自己的 flag 才清理，
    /// 避免先完成者把仍在下载任务的取消标志清掉（取消后重下的新任务同样受此保护）。
    pub(crate) fn release(&self, flag: &Arc<AtomicBool>) {
        if let Ok(mut inner) = self.inner.lock() {
            if inner
                .current
                .as_ref()
                .is_some_and(|active| Arc::ptr_eq(&active.cancel, flag))
            {
                inner.current = None;
            }
        }
    }

    /// 取消进行中的下载：带 `request_id` 时只取消对应任务，避免迟到的旧取消误伤刚重入的新任务；
    /// 无匹配活动任务时记入待取消队列，供稍后到达的下载任务在 `acquire` 时立即生效。
    /// 不带 id 时取消当前任务（兼容旧调用与桌面端）。
    pub(crate) fn cancel(&self, request_id: Option<&str>) -> Result<(), AppError> {
        let mut inner = self
            .inner
            .lock()
            .map_err(|_| AppError::Io("更新下载状态锁不可用".into()))?;
        if let Some(active) = inner.current.as_ref() {
            let matches = request_id.is_none() || active.request_id.as_deref() == request_id;
            if matches {
                active.cancel.store(true, Ordering::SeqCst);
                return Ok(());
            }
        }
        if let Some(id) = request_id {
            if !inner.pending_cancel.iter().any(|pending| pending == id) {
                if inner.pending_cancel.len() >= MAX_PENDING_CANCELS {
                    inner.pending_cancel.pop_front();
                }
                inner.pending_cancel.push_back(id.to_owned());
            }
        }
        Ok(())
    }

    /// 分片写入互斥锁：所有下载任务（含已被取消的旧任务）共用同一把锁。
    pub(crate) fn io_lock(&self) -> Arc<Mutex<()>> {
        self.io_lock.clone()
    }

    /// 抢占槽位（桌面端 Command 使用；桌面端暂无取消入口）。
    pub(crate) fn acquire_slot(&self) -> Result<Arc<AtomicBool>, AppError> {
        self.acquire(None)
    }

    pub(crate) fn release_slot(&self, flag: &Arc<AtomicBool>) {
        self.release(flag);
    }

    #[cfg(test)]
    fn current_flag(&self) -> Option<Arc<AtomicBool>> {
        self.inner
            .lock()
            .ok()
            .and_then(|inner| inner.current.as_ref().map(|active| active.cancel.clone()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn acquire_rejects_reentry_and_release_frees_slot() {
        let state = UpdateDownloadState::default();
        let first = state.acquire(None).unwrap();
        let err = state.acquire(None).unwrap_err();
        assert!(matches!(err, AppError::UpdateBusy(_)), "下载中重入被拒");
        let dto = crate::domain::error::AppErrorDto::from(err);
        assert_eq!(dto.code, "UPDATE_7004");
        state.release(&first);
        assert!(state.acquire(None).is_ok(), "释放后可再次下载");
    }

    #[test]
    fn release_only_clears_own_flag() {
        let state = UpdateDownloadState::default();
        let current = state.acquire(None).unwrap();
        let stale = Arc::new(AtomicBool::new(false));
        state.release(&stale);
        assert!(state.acquire(None).is_err(), "别人的 flag 不得清理槽位");
        assert!(
            state.current_flag().is_some_and(|f| Arc::ptr_eq(&f, &current)),
            "取消标志仍归属当前任务"
        );
        state.release(&current);
        assert!(state.current_flag().is_none());
    }

    /// 取消是异步的：旧任务可能仍卡在阻塞读写里，此时用户重下必须能拿到槽位。
    #[test]
    fn acquire_allows_reentry_after_cancel() {
        let state = UpdateDownloadState::default();
        let cancelled = state.acquire(None).unwrap();
        cancelled.store(true, Ordering::SeqCst);

        let restarted = state.acquire(None).expect("取消后重下应放行");
        assert!(state.current_flag().is_some_and(|f| Arc::ptr_eq(&f, &restarted)));

        // 旧任务收尾不得清掉新任务的槽位，新任务自己收尾才释放
        state.release(&cancelled);
        assert!(state.current_flag().is_some_and(|f| Arc::ptr_eq(&f, &restarted)));
        state.release(&restarted);
        assert!(state.current_flag().is_none());
    }

    /// 迟到的旧取消（request_id 不匹配）不得取消刚重入的新任务。
    #[test]
    fn cancel_is_scoped_by_request_id() {
        let state = UpdateDownloadState::default();
        let first = state.acquire(Some("1".into())).unwrap();
        state.cancel(Some("2")).unwrap();
        assert!(!first.load(Ordering::SeqCst), "不匹配的请求 ID 不取消当前任务");
        state.cancel(Some("1")).unwrap();
        assert!(first.load(Ordering::SeqCst), "匹配的请求 ID 取消任务");

        let second = state.acquire(Some("3".into())).unwrap();
        state.cancel(Some("1")).unwrap();
        assert!(!second.load(Ordering::SeqCst), "迟到的旧取消不误伤新任务");
        state.cancel(None).unwrap();
        assert!(second.load(Ordering::SeqCst), "无 ID 取消当前任务");

        // 之前为 "2" 记录的待取消在它真正到达槽位时生效
        let delayed = state.acquire(Some("2".into())).unwrap();
        assert!(delayed.load(Ordering::SeqCst), "先到的取消在后到的下载上生效");
        let fresh = state.acquire(Some("4".into())).unwrap();
        assert!(!fresh.load(Ordering::SeqCst), "待取消只消费一次");
    }

    /// 取消先于下载命令进入槽位（async 下载命令尚未被 poll）时不得丢失。
    #[test]
    fn cancel_before_acquire_is_remembered() {
        let state = UpdateDownloadState::default();
        state.cancel(Some("10")).unwrap();
        let flag = state.acquire(Some("10".into())).unwrap();
        assert!(flag.load(Ordering::SeqCst));
        assert!(
            !state.acquire(Some("11".into())).unwrap().load(Ordering::SeqCst),
            "其它请求不受影响"
        );
    }
}
