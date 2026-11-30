use tauri::AppHandle;

#[cfg(desktop)]
use tauri_plugin_autostart::ManagerExt;

use crate::domain::error::{AppError, AppErrorDto};

/// 把平台插件错误收敛为统一的 IO 错误，保留动作上下文供设置页回显。
fn autostart_error(action: &str, error: impl std::fmt::Display) -> AppErrorDto {
    AppError::Io(format!("{action}: {error}")).into()
}

/// 读取操作系统的登录启动项状态；移动端没有该能力，恒为 false。
#[tauri::command]
pub fn autostart_status(app: AppHandle) -> Result<bool, AppErrorDto> {
    #[cfg(desktop)]
    {
        app.autolaunch()
            .is_enabled()
            .map_err(|error| autostart_error("读取开机自启动状态失败", error))
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
        Ok(false)
    }
}

/// 开启或关闭开机自启动，返回操作系统确认后的实际状态。
#[tauri::command]
pub fn autostart_set_enabled(app: AppHandle, enabled: bool) -> Result<bool, AppErrorDto> {
    #[cfg(desktop)]
    {
        let manager = app.autolaunch();
        let result = if enabled {
            manager.enable()
        } else {
            manager.disable()
        };
        result.map_err(|error| autostart_error("更新开机自启动设置失败", error))?;
        manager
            .is_enabled()
            .map_err(|error| autostart_error("读取开机自启动状态失败", error))
    }
    #[cfg(not(desktop))]
    {
        let _ = (app, enabled);
        Err(autostart_error(
            "更新开机自启动设置失败",
            "当前平台不支持开机自启动",
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autostart_errors_use_io_domain_and_keep_context() {
        let dto = autostart_error("更新开机自启动设置失败", "registry denied");
        assert_eq!(dto.code, "IO_5001");
        assert!(dto.message.contains("更新开机自启动设置失败"));
        assert!(dto.message.contains("registry denied"));
    }
}
