# GitNote Release 发布步骤与规范

本流程参考 AISwitch 的发布设计：先创建唯一 Draft Release，再由 macOS（仅 Apple Silicon）、Linux、Windows、Android 并行上传安装包和 updater 签名清单，全部成功后才公开 Release。GitNote 暂不提供 Intel macOS 安装包。

## 一次性配置

1. 在本地生成 Tauri updater 密钥：`pnpm tauri signer generate -w ~/.config/gitnote/gitnote.key`。私钥只保存于密码管理器，不得提交仓库。
2. 将私钥内容配置到 GitHub 仓库 `Settings → Secrets and variables → Actions`：
   - `TAURI_SIGNING_PRIVATE_KEY`
   - `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
3. 将生成的 `.pub` 内容写入 `src-tauri/tauri.conf.json` 的 `plugins.updater.pubkey`。公钥可以提交；私钥和密码绝不进入日志、Issue 或 Release。
4. 确认仓库 Actions 允许 `contents: write`，并启用 GitHub Releases。
5. 配置 Android 签名 Secret：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。Keystore 私钥只保存于密码管理器，不提交仓库。
6. 准备**公开分发仓库**（只放签名资产与更新清单，不含源码，源码仓库可以保持私有）：
   - GitHub：`wzy-777/GitNote-Releases`（公开）
   - Gitee：`gitee.com/Zhiyuan_WZY/GitNote-Releases`（公开；首次发布时若仓库不存在，`publish-gitee-release.mjs` 会用 `GITEE_TOKEN` 自动创建并初始化 README）
7. 配置公开分发仓库的发布凭证（仅存于源码仓库 Actions Secrets，不进入客户端）：
   - `DIST_GITHUB_TOKEN`：Fine-grained PAT / token，仅授予 `wzy-777/GitNote-Releases` 的 `Contents: Read and write` 权限。
   - `GITEE_TOKEN`：Gitee 私人令牌，授予 `projects` 权限（用于创建发行版、上传附件、更新 `latest.json` 与首次自动建仓）。
   - 两个分发仓库必须保持公开，客户端只匿名下载；令牌只用于 CI 同步。

## 发布步骤

1. 从 `main` 创建发布 PR，更新 `package.json`、`src-tauri/tauri.conf.json`、`src-tauri/Cargo.toml` 三处版本，并更新变更日志。
2. 本地执行 `pnpm build && pnpm test && pnpm lint && (cd src-tauri && cargo test)`。
3. 创建并推送 SemVer 标签：`git tag vMAJOR.MINOR.PATCH && git push origin vMAJOR.MINOR.PATCH`。标签必须与三处版本完全一致。
4. GitHub Actions 自动校验版本，创建/复用同标签 Draft Release，并执行 Apple Silicon macOS、Linux、Windows 与 Android `arm64-v8a` 构建。不要手动上传未签名或未校验的安装包。
5. 检查所有矩阵任务成功，确认 Release 包含 `latest.json` 及各平台 `.app.tar.gz`、`.AppImage`、`.deb`、`.msi`/`.exe`、`.apk`、`.aab` 资产；再由 `publish-release` 自动公开源码仓库 Release。
6. `publish-distribution` 自动把同一批资产同步到公开分发仓库：GitHub `GitNote-Releases` 创建/更新正式 Release，Gitee `Zhiyuan_WZY/GitNote-Releases`（不存在时自动创建公开仓库）创建发行版并上传附件，并分别生成指向对应镜像的 `latest.json`（Gitee 同时更新仓库根目录的 `latest.json`，客户端通过 web raw 端点 `https://gitee.com/Zhiyuan_WZY/GitNote-Releases/raw/master/latest.json` 读取；不要使用 Gitee API v5 的 `raw/latest.json`，该端点匿名访问返回 401）。任一同步失败视为发布失败。Gitee 附件上传使用原生 `https` 请求且不设 5 分钟 headersTimeout；受 GitHub runner 到 Gitee 跨国链路限制，单连接约 20KB/s，脚本默认按 4 路并发优先上传大文件，跳过 Gitee 上同名且大小一致的既有附件（失败重试可断点续传），并对单文件超时/断连自动清理残留并重试 3 次；可通过 `GITEE_UPLOAD_CONCURRENCY` / `GITEE_UPLOAD_ATTEMPTS` / `GITEE_UPLOAD_IDLE_TIMEOUT_MINUTES` 调整。若个别版本补同步，可手动触发 `Gitee Distribution Sync` 工作流（输入已发布标签），或在本机使用 `GITEE_TOKEN` 执行 `node scripts/publish-gitee-release.mjs --tag vX.Y.Z --assets <资产目录> --body <release-body.md>` 后校验清单。
7. 在干净环境安装每个平台包，启动 GitNote，进入「设置 → 软件更新」，验证能发现新版本、下载、安装并自动重启；可分别验证 GitHub 不可达时自动采用 Gitee、Gitee 不可达时自动采用 GitHub，以及主镜像下载失败时自动切换另一镜像重试；弱网下下载中断 / 取消后重试（或重启应用后重试）应从断点续传（桌面 `app_cache_dir/updates/gitnote-desktop-<version>.part`、Android `updates/gitnote-<version>.apk.part` 保留且进度从已有字节继续）。

## 发布前故障恢复演练清单

发布 PR 合并前逐项执行并勾选，结果（日期 / 版本 / 结论）写入 PR 描述。手册见 `docs/INCIDENT_RECOVERY.md`。

- [ ] `pnpm test:drills` 通过：保存失败保留原内容、误删可从 Git 历史恢复。
- [ ] 手动：断网后编辑并保存，恢复网络后同步成功，本地内容无丢失。
- [ ] 手动：设置 → 账户与仓库 → 仓库行「检查」刷新占用并在弹窗返回无 error。
- [ ] 确认 `docs/TROUBLESHOOTING.md` 的放行步骤与本版本安装包一致（未签名平台）。

## macOS 安装提示

GitHub 提供的 macOS DMG 仅面向 Apple Silicon（Apple 芯片）Mac，且未使用 Apple Developer ID 签名与公证。首次打开时，macOS 可能提示“无法验证开发者”或“应用已损坏”，这是系统的 Gatekeeper 安全提示，不代表安装包下载不完整。

安装步骤：

1. 将 `GitNote.app` 拖入“应用程序”目录。
2. 若双击仍提示“应用已损坏”，打开“终端”执行：

   ```bash
   xattr -cr /Applications/GitNote.app
   ```

3. 回到“应用程序”目录，右键 GitNote.app，选择“打开”，并在系统提示中确认。

也可以在“系统设置 → 隐私与安全性”中点击“仍要打开”。请确认下载来源为本项目公开分发仓库（GitHub `wzy-777/GitNote-Releases` 或 Gitee `Zhiyuan_WZY/GitNote-Releases`），并只对你信任的安装包执行上述命令。

## 版本、签名与回滚规范

- 版本遵循 SemVer（`MAJOR.MINOR.PATCH`）；破坏性配置或数据迁移升级 MAJOR，向后兼容功能升级 MINOR，缺陷修复升级 PATCH。
- `latest.json` 由 `publish-updater-manifest` 任务汇总各平台签名后生成，`notes` 取自 Release 正文的「更新内容」段落（发布前校验非空）；客户端只接受匹配 `pubkey` 的签名资产，禁止关闭签名校验。
- 公开分发仓库的 GitHub `latest.json` 资产地址指向 `wzy-777/GitNote-Releases/releases/download/{tag}/...`；Gitee 清单由 `publish-gitee-release.mjs` 按同名附件重写下载地址并保持签名不变。客户端更新检查默认并发探测两个镜像并优先采用最先成功响应者（先完成者失败时回退另一个），可在设置 → 软件更新手动固定为 GitHub 或 Gitee；下载失败时切换另一镜像重试同版本。
- 源码仓库设为私有后，旧版本客户端仍指向旧 GitHub 地址会无法继续自动更新：应先在旧客户端可访问时发布一个带有新分发仓库地址的版本，再切换源码仓库可见性。
- 发布失败时 Draft Release 保持草稿，修复后可重新运行同一标签；不得删除并复用不同版本的标签。
- 若标签被删除后重新推送（retag），GitHub 会把原 Draft Release 的 `tag_name` 改写为 `untagged-<hash>`，导致按标签查不到；工作流会自动按 `name` 找回同名孤立草稿并修复 `tag_name`，但同名孤立草稿多于一个时会中止并要求人工清理。
- 发现严重问题时，先将 Release 标记为 pre-release 或撤回资产，再发布修复版本。不要重写已经公开的标签或签名资产。
- 更新失败不应影响本地笔记数据；客户端保留当前版本，用户可继续离线编辑和同步。

## CI 门禁

- `pnpm release:check <tag>`：校验标签与三处版本一致。
- `pnpm build`、`pnpm test`、`pnpm lint`、`cargo test` 全部通过后才允许合并发布 PR。
- 任何 Secret 泄漏、签名失败、资产缺平台、updater 清单缺失（含 `notes` 更新说明为空），或公开分发仓库（GitHub / Gitee）同步失败，均视为发布失败并阻止发布。

## Android 发布包

公开分发仓库提供 Android `arm64-v8a` universal Release APK 和 AAB（`GitNote-v<version>-android-arm64.apk` 及 `.sha256` 校验和）。APK 可直接安装，AAB 面向 Google Play 上传。当前自动打包只覆盖 64 位 Android；iOS 需要 Apple 签名与分发账号，不通过本流程自动出包。Android 端并发读取 GitHub 与 Gitee 分发仓库最新 Release 并采用最快成功响应的镜像（也可在设置中固定），主镜像下载失败时自动换另一镜像重试同版本 APK。
