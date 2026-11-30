import { isDesktopApp } from "@/platform/runtime";
import { CaptureSettings } from "./CaptureSettings";
import { StartupSettings } from "./StartupSettings";

/** 设置 → 通用：桌面端包含快速捕捉与开机自启动；移动端只保留捕捉说明。 */
export function GeneralSettings() {
  return (
    <div className="space-y-4">
      <CaptureSettings />
      {isDesktopApp() ? <StartupSettings /> : null}
    </div>
  );
}
