# GitNote 多空间重构 — 阶段 0 交接文档

> 日期：2026-11-04
> 交接范围：多空间仓库工作台的阶段 0（契约冻结、Rust/TS 验证、基准与工具链）
> 当前结论：**阶段 0 尚未完成，阶段 1 未启动**。契约与本地 Rust/TS 验证已完成大部分；剩余项见「未完成事项」。

## 1. 背景与路线决定

用户提供的架构评估报告位于 `docs/GITNOTE_ARCHITECTURE_REDESIGN_REPORT.md`（该文件本身未提交）。目标是「多空间仓库工作台」：Notebook 与独立 Git Sync Folder 成为并存的一等 Space，通过稳定 URI 跨空间引用文件/目录。

已作出的路线决定：

- 多空间工作台作为**独立架构计划**推进，不插入当前 M1–M4（信任、编辑手感、AI、移动成熟度）主线。
- 阶段 0 完成前不启动阶段 1，不改运行时代码。
- 保留 React + TypeScript + Tauri + Rust 技术栈；不迁移 Flutter。
- Git 工作树中的用户文件是唯一数据权威；索引、链接图、缓存均可重建。
- 现有笔记仓库格式、Git 历史、`.md` / `.gitnote` 与仓库内 `.gitnote/` 数据必须兼容。
- 本机路径、凭证、平台安全状态不得写入仓库、URI、日志或前端状态。
- 迁移必须可回退；兼容与数据保留未验证前不移除旧活动仓库路径。

## 2. 已完成的决策

### 2.1 Space URI 首版契约（仅语法层）

文件：`docs/ADR/0001-multi-space-workbench.md` §「首版 URI 契约」。

- URI：`gitnote://space/{space_id}/{encoded_path}?kind=file|folder`。
- `space_id`：26 位大写 Crockford Base32，正则 `[0-9A-HJKMNP-TV-Z]{26}`。
- 路径按 `/` 分段；每段按 UTF-8 字节使用 RFC 3986 unreserved 字符（`A-Z a-z 0-9 - . _ ~`）+ `%HH` 编码，十六进制大写。
- 只允许一个 `kind` 查询参数；拒绝 fragment、额外 query、绝对路径、空段、`.`、`..`、NUL/C0/DEL、反斜杠、编码后的 `/`、畸形百分号、非 UTF-8、未知 scheme/kind。
- 路径比较**大小写敏感、不做 NFC/NFD 归一化**；运行时仍需按目录项字节精确匹配，无法唯一寻址时返回冲突，不得改写 URI。
- URI 语法验证后，实际 mount 仍须执行 canonical path containment 检查。

### 2.2 Space 身份与复制处置

- 仓库侧身份：`.gitnote/space.json`，仅 `{"schemaVersion":1,"spaceId":"<26 位>"}`；不写本机路径、远端地址、凭证。
- 设备侧 Registry：按 `spaceId` 记录 mount、展示名、去掉凭证后的远端指纹与可用状态；Registry 不是用户数据权威。
- 重复判定：同一 `spaceId` 出现在不同规范化 mount，或对应不同远端指纹 → `DuplicateSpaceId`；只读判定，不自动合并/改 ID/改链接。
- 用户处置：
  - 「副本/新空间」：生成新 ID 写入副本 `.gitnote/space.json`；副本内旧 URI 保持不变，由显式修复流程处理。
  - 「同一空间新设备/新位置」：登记新 mount，旧 mount 标离线，不生成新 ID。
- clone/pull/fetch 永不改写 `space.json`；正常克隆保留同一 ID。
- 目标路径不存在 → `TargetMissing`，不静默改写引用；跨设备外部重命名不承诺自动推断。

### 2.3 Notebook / Sync Folder 首版能力边界

| 能力 | Notebook | Sync Folder |
|---|---|---|
| Git clone/fetch/pull/push | 现有能力 | 独立仓库与同步状态 |
| 笔记语义 | 支持 | 普通文件，不自动创建笔记对象 |
| Wiki、标签、回收站 | 现有能力 | 不启用 |
| 文件/目录浏览 | 笔记树与附件 | 原位浏览与只读预览 |
| 搜索 | 标题与正文 | 仅名称/路径/类型/大小/修改时间；正文索引需新 ADR |
| 跨空间 Resource Ref | 可发起/接收 | 可作为目标 |
| 忽略与大文件 | 现有规则 | 遵循 `.gitignore` 与用户选择；超限走系统打开器；符号链接不越界 |

变更本表需新增 ADR；不表示 Sync Folder 已进入产品路线图。

## 3. 已完成的代码与文档

| 文件 | 变更 |
|---|---|
| `docs/ADR/0001-multi-space-workbench.md` | 新增 ADR：路线、契约、身份、能力矩阵、验收结论、执行记录 |
| `docs/ARCHITECTURE.md` | §2 标明「当前系统架构」，与候选目标分离 |
| `docs/ROADMAP.md` | 记录独立架构计划，不插队 M1–M4 |
| `docs/PERF_BASELINE.md` | 增加阶段 0 扩展与 10k 实测数据 |
| `docs/GITNOTE_ARCHITECTURE_REDESIGN_REPORT.md` | 增加指向 ADR 的状态链接 |
| `tests/fixtures/space-uri.json` | 28 条 TS/Rust 共用 golden fixtures |
| `tests/fixtures/space-identity.json` | 14 条 Space 身份决策场景 |
| `src/features/space/spaceUri.ts` | TS 解析/构建实现 |
| `src/features/space/spaceUri.test.ts` | TS fixture 测试 |
| `src/features/space/spaceIdentity.ts` | Space 身份决策纯函数（未接线） |
| `src/features/space/spaceIdentity.test.ts` | 身份 fixture 测试 |
| `src-tauri/src/domain/space_uri.rs` | Rust 解析/构建实现 + 同 fixture 单测 |
| `src-tauri/src/domain/mod.rs` | 注册 `space_uri` 模块 |
| `src-tauri/src/perf_baseline.rs` | 新增 10k 搜索/首次 Wiki 索引/目录树基准 |

注意：以上改动**均未提交**；工作区还有大量与本任务无关的未提交修改，不要整体提交或清理。

## 4. 验证结果

### 4.1 前端

最后运行（TS 代码未再改动）：

- `pnpm build`：通过。
- `pnpm test`：237 个测试文件通过、1 个跳过；1468 项通过、1 项跳过。
- `pnpm lint`：通过。
- `pnpm exec vitest run src/features/space/spaceUri.test.ts`：29 项通过（28 条 fixtures + 1 条 builder 非法输入）。

### 4.2 Rust（clang64 / gnullvm）

在 `x86_64-pc-windows-gnullvm` 工具链下：

- 完整 crate 测试目标可编译（`cargo test --lib --no-run`）。
- `space_uri` 测试通过：2 passed，456 filtered。
- 10k 基准（debug，手动 ignored）：
  - `search_10000`：2505.6 ms
  - `first_wiki_index_10000`：16466.6 ms
  - `tree_10000_notes`：483.9 ms
- 全量 Rust 单测（2026-11-04 修复后）：**452 passed / 0 failed / 8 ignored**。

以下 14 项失败为修复前的历史记录，已通过统一仓库相对路径为 `/` 与测试夹具关闭 `core.autocrlf` 解决：

- `encrypted_notes_drill::encrypted_note_is_unreadable_on_disk_but_readable_when_unlocked`
- `repositories::asset_files::tests::import_bytes_writes_to_assets_and_returns_rel_path`
- `repositories::asset_files::tests::import_from_path_copies_source`
- `repositories::file_tree::tests::builds_tree_dirs_first_and_skips_hidden`
- `repositories::git2_remote::tests::resolve_conflicts_allows_envelope_over_envelope`
- `repositories::git2_remote::tests::resolve_conflicts_keeps_plaintext_flow_untouched`
- `repositories::note_files::tests::unique_note_path_normalizes_and_avoids_collisions`
- `services::asset_service::tests::import_asset_copies_existing_file`
- `services::asset_service::tests::import_bytes_validates_empty_and_name`
- `services::note_favorite_service::tests::toggles_and_lists_existing_favorites`
- `services::note_service::tests::import_note_writes_to_current_dir_with_unique_name`
- `services::note_service::tests::list_notes_reads_display_title`
- `services::search_service::tests::search_sorts_title_matches_first_and_ignores_git`

典型差异：测试期望 `sub/body.md`，Windows 实际 `sub\body.md`。

### 4.3 基准环境

- 设备：Intel Core i5-11300H，4 核 / 8 线程，15.8 GB。
- 系统：Windows 11 Pro 10.0.26200。
- 工具链：Rust 1.99.1，host `x86_64-pc-windows-gnullvm`，LLVM 23.1.3。
- 构建：debug（test profile）。
- 10k 数据仅作同机同构建模式基线，不与 macOS 或 release 数据比较；10k 产品阈值未定。

## 5. 本机工具链现状

| 工具链 | 状态 | 用途 |
|---|---|---|
| MSYS2 mingw64 Rust 1.99.1（GNU） | 已安装 | 独立模块测试；整包 `cdylib` 链接报 `export ordinal too large`，测试 exe 启动报 `STATUS_ENTRYPOINT_NOT_FOUND` |
| MSYS2 clang64 Rust 1.99.1（`gnullvm`） | 已安装 | 完整 crate 测试目标可编译/运行；`cargo build --lib` 的 cdylib 仍报 `__mingw_dll_do_global_ctors` / `atexit` 未定义 |
| mingw64 CMake | 已安装 | libgit2/OpenSSL 原生构建 |
| MSVC / VS Build Tools | **未安装** | 完整 Tauri Windows 应用构建仍需要 |

### 5.1 VS Build Tools 安装尝试记录

- `winget` 能找到 `Microsoft.VisualStudio.2022.BuildTools 17.14.44`。
- 安装器 `vs_BuildTools.exe` 已成功下载到 `%TEMP%\vs_BuildTools.exe`，大小 4,474,816 字节，Authenticode 签名有效（Microsoft Corporation）。
- 但安装器运行返回 **5004**：其内部 WebClient/BITS/WinInet 下载 `vs_installer.opc` 时全部超时。
- 日志：`C:\Users\Zhiyuan\AppData\Local\Temp\dd_bootstrapper_20261104095249.log`。
- 失败 URL：`https://download.visualstudio.microsoft.com/download/pr/6bd63d7f-1818-4e03-a552-9feb11496c19/0981F0E2B20CD2CF8D8DFCD540158ADC2F0138BA32603B66497C42CE892855A3/vs_installer.opc`（总大小 33,102,144 字节）。
- 引导缓存：`C:\ProgramData\Microsoft\VisualStudio\Packages\_bootstrapper`（`vs_installer` 目录为空）。

### 5.2 网络特性（重要）

- 系统 WinINET 代理：`127.0.0.1:7897`；WinHTTP 为 Direct。
- 直连 IPv4 访问 CDN 根路径/HEAD 可通；**完整 GET 会被重置**。
- **Range 请求可成功**（HTTP 206），已验证边缘：`122.225.106.132`、`49.116.88.53`、`58.217.195.42`。
- 通过不同 DNS（223.5.5.5 / 119.29.29.29 / 8.8.8.8）会得到不同边缘 IP，部分可用。
- 曾提出临时把 `download.visualstudio.microsoft.com` 映射到可用边缘（hosts），让 BITS 走 Range；**该操作被用户拒绝，未执行**，hosts 文件未修改。
- 已用 Range 分块（512 KB）成功下载 VS 引导器；`vs_installer.opc` 尚未下载。

## 6. 未完成事项

- [ ] 阶段 0 退出条件第 4 项：Space 身份场景契约已完成（`space-identity.json` 14 条，TS `decideSpaceIdentity` 消费）；Registry/Router 真实集成执行属于阶段 1。
- [x] 阶段 0 退出条件第 5 项：Sync Folder + 大附件数据集已定义并实测（1,000 个普通文件 + 5×20 MB）；10k 已完成 3 次重复，并采集轮末近似峰值 RSS（19.8 MiB）。
- [ ] 阶段 0 退出条件第 6 项：Desktop / Android / iOS 核心流程证据未采集。
- [x] 阶段 0 退出条件第 7 项：Windows 路径可移植性已修复（`domain/path.rs` 统一 `/`，测试夹具关闭 autocrlf）；Rust 全量 452 passed / 0 failed / 8 ignored。
- [ ] 完整 Tauri Windows 应用构建未验证：VS Build Tools 未安装；gnullvm cdylib 链接失败。
- [x] 10k 已完成 3 次重复（冷/最小/中位/最大）并采集轮末近似峰值 RSS；release 数据仍未做。
- [ ] Space ID 的生成算法/ULID 实现、`.gitnote/space.json` 写入与迁移流程未实现（阶段 1）。

## 7. 下一步计划（按优先级）

### P0：决定 Windows 构建工具链

**方案 A（推荐，若网络可调整）**：让代理/网络允许 `download.visualstudio.microsoft.com` 的完整 GET，然后重跑已下载的引导器：

```powershell
& "$env:TEMP\vs_BuildTools.exe" --passive --wait --norestart --nocache `
  --installPath D:\BuildTools `
  --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended
```

或重跑：

```powershell
winget install --id Microsoft.VisualStudio.2022.BuildTools -e `
  --accept-package-agreements --accept-source-agreements `
  --override "--passive --wait --norestart --nocache --installPath D:\BuildTools --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
```

**方案 B（需管理员明确批准）**：临时在 hosts 把 `download.visualstudio.microsoft.com` 指向可用边缘（如 `122.225.106.132`），先用 BITS 验证 `vs_installer.opc` 能否下载；成功后再运行安装器，结束后立即移除 hosts 记录。不得在未获批准时修改 hosts。

**方案 C（不装 MSVC）**：把完整 Rust/Windows 构建交给 CI 的 `windows-latest`（自带 MSVC）；本机只保留 clang64 单元测试能力。需在 CI 中处理现有的 14 个 Windows 路径失败。

### P1：修复 Windows 路径可移植性

单独提 PR：统一 Rust 公开 DTO/测试中的路径分隔符（建议统一为 `/`，与 URI 契约一致），或让测试按平台构造期望值。不要与 Space URI 契约改动混在一起。

### P2：补齐阶段 0 数据集

在 `src-tauri/src/perf_baseline.rs` 增加 Sync Folder 数据集：
- 1k 普通文件 + 目录；5 个 20 MB 附件；记录打开、路径/元数据索引、同步耗时。
- 固定数据集生成规则、设备、构建模式、重复次数；结果写入 `docs/PERF_BASELINE.md`。

### P3：阶段 1 前置

- 实现 Space Registry 与 `.gitnote/space.json` 的显式写入/迁移（需用户可见提交）。
- 建立 Router/Registry 集成 fixtures：复制 ID、未挂载、TargetMissing、移动路径、冲突。
- 不得自动改写用户 URI 或 Space ID。

### P4：跨端证据

- Desktop：Windows/macOS 现有仓库打开、搜索、同步、冲突恢复。
- Android/iOS：沙盒仓库打开、离线编辑、恢复同步；记录真机/模拟器版本与差异。
- 浏览器 mock 不能标记为原生平台证据。

## 8. 常用命令

前端门禁：

```bash
pnpm build && pnpm test && pnpm lint
pnpm exec vitest run src/features/space/spaceUri.test.ts
```

clang64 Rust 测试（无需 MSVC）：

```powershell
$env:PATH = "C:\msys64\clang64\bin;C:\msys64\usr\bin;$env:PATH"
$env:CARGO_TARGET_DIR = "$env:TEMP\gitnote-target-clang64"
cargo test --locked --lib --manifest-path src-tauri/Cargo.toml space_uri --no-run
$wv = Get-ChildItem "$env:CARGO_TARGET_DIR\debug\build" -Recurse -Filter WebView2Loader.dll |
  Where-Object { $_.DirectoryName -like '*\x64' } | Select-Object -First 1
$env:PATH = "$($wv.DirectoryName);$env:PATH"
cargo test --locked --lib --manifest-path src-tauri/Cargo.toml space_uri
cargo test --locked --lib --manifest-path src-tauri/Cargo.toml perf_baseline_10000 -- --ignored --nocapture
```

MSVC 环境就绪后：

```powershell
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo build --locked --manifest-path src-tauri/Cargo.toml
```

## 9. 注意事项

- 当前工作区有大量无关未提交改动；只提交本任务涉及的文件，提交前逐项 `git diff`。
- 不要为了让测试变绿而修改 `space_uri` 的编码规则；14 个 Windows 失败是独立问题。
- 不要把候选 Space/URI 设计提前接入产品 UI 或 IPC；阶段 1 未获授权。
- CDN 的可用 IP 会变化；Range 下载参数：`--http1.1`、`-H "Range: bytes=..."`、`-A "Mozilla/5.0"`、`--resolve host:443:IP`。
- `ca-certificates` 在 clang64 安装时曾因 PATH 缺 `mkdir/cp` 报 post-install 警告；不影响本次测试，但如需 TLS 工具建议重装该包并确保 `C:\msys64\usr\bin` 在 PATH。
- 未执行的操作：hosts 映射、MSVC 安装、Android/iOS 设备验证。不要把它们当成已完成。

## 10. 交接检查清单

- [ ] 接手人确认阶段 0 仍未完成，未启动阶段 1。
- [ ] 先看 `docs/ADR/0001-multi-space-workbench.md` 与 `docs/PERF_BASELINE.md`。
- [ ] 复跑前端门禁与 `spaceUri` TS 测试。
- [ ] 决策 Windows 工具链（MSVC / CI / 维持 clang64）。
- [ ] 修复或登记 14 个 Windows 路径测试失败。
- [ ] 定义 Sync Folder 数据集并补基准。
- [ ] 采集桌面/Android/iOS 证据。
- [ ] 关闭阶段 0 后再开阶段 1。
