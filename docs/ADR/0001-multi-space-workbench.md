# ADR-0001：多空间仓库工作台评估与阶段 0 契约

> 状态：独立架构计划；阶段 0 契约完成；**阶段 1 已获用户授权（2026-11-23），首版纵向切片实现中**
> 日期：2026-11-03（阶段 0）、2026-11-23（阶段 1 授权）
> 来源：[架构评估与目标架构设计](../GITNOTE_ARCHITECTURE_REDESIGN_REPORT.md)

## 背景

候选目标架构将现有“多个笔记仓库中选择一个活动仓库”的模型，升级为 Notebook 与普通 Git 同步文件夹并存的多空间工作台。该变化会影响领域模型、配置注册表、Rust IO 运行时、搜索索引、资源寻址、同步调度和桌面/移动导航。

路线选择：多空间工作台作为独立架构计划推进，不打断当前产品路线图的信任、编辑体验、AI 和移动成熟度主线。阶段 0 完成前不启动阶段 1 或运行时代码变更；如后续需要占用产品里程碑容量，再单独调整 `ROADMAP.md`。

## 当前事实

- 应用已有多笔记仓库注册表，但运行时由单个 `active_repo_id` 驱动。
- 现有笔记仓库格式、Git 历史、`.md` / `.gitnote` 文件及仓库内 `.gitnote/` 数据必须保持兼容。
- 文件与 Git IO 位于 Rust；前端通过 `src/api/` 进入 IPC；Rust Service 依赖 Repository trait。
- 桌面与移动端共享业务语义、分别组装壳；平台能力收敛在 platform 边界。
- `docs/PERF_BASELINE.md` 已覆盖 1000 篇搜索、Wiki 索引、目录树、批量导入、附件和同步状态，以及 5000 行编辑器基准。

## 阶段 0 决策

### 已确认的不变量

1. 保留 React、TypeScript、Tauri 与 Rust 技术栈；暂不评估全量 Flutter 迁移。
2. Git 工作树中的用户文件仍是唯一笔记/文件数据权威；索引、链接图、缓存均可重建。
3. 现有笔记仓库格式和历史兼容；阶段 0 不写入仓库元数据，也不改动已有链接。
4. Space 本机路径、凭证和平台安全状态不得写入仓库、URI、日志或前端状态。
5. 目标能力按 `shared` 评估，分别记录 Desktop 与 Mobile 证据，不把桌面三栏或移动单栏交互固化进共享领域模型。
6. 逐阶段迁移必须可回退；未完成兼容和数据保留验证前，不移除旧活动仓库路径。

### 首版 URI 契约（实现前契约）

- `Space ID` 固定为 26 字符大写 Crockford Base32：`[0-9A-HJKMNP-TV-Z]{26}`。生成算法、持久化位置与仓库副本识别见本文档「Space 身份与复制处置」。
- URI 固定为 `gitnote://space/{space_id}/{encoded_path}?kind=file|folder`；只允许一个 `kind` 查询参数，不允许 fragment、额外 query 或 userinfo/authority 变化。
- 路径以 `/` 分段；每段按 UTF-8 字节使用 RFC 3986 unreserved 字符集（`A-Z a-z 0-9 - . _ ~`）和 `%HH` 编码，百分号十六进制输出大写。`/` 只作分隔符，解码段中的 `/` 与 `\\` 均拒绝。
- 拒绝空路径/段、`.`、`..`、NUL/C0/DEL 与 C1 控制字符（U+0080–U+009F）、畸形百分号编码、非 UTF-8 字节、POSIX 与 Windows 绝对路径（含盘符形式 `C:/...` 与 `C:foo`）、未知 scheme/kind/参数。URI 语法验证后仍须对实际 mount 执行 canonical path containment 检查。
- 相对路径比较保持大小写敏感且不做 Unicode 归一化。该规则避免 URI 层静默合并不同字节路径；目标文件系统若不能区分两个 URI 指向的名字，应返回明确冲突/不可寻址结果，不得改写 URI。
- parser 接受非规范编码（小写十六进制、对 unreserved 字符的多余 percent-encoding），builder 统一输出规范形式。链接等价性按解码后的 `spaceId + path + kind` 比较，不比较原始 URI 字符串；Link Graph 与失效链接检测统一使用该口径。
- `tests/fixtures/space-uri.json` 是当前 TS/Rust parser-builder 的共同 golden corpus。协议尚未用于用户数据，因此在阶段 1 批准前仍可通过 ADR 版本化变更。

### 候选领域词汇

| 名称 | 阶段 0 临时定义 | 尚未冻结的部分 |
|---|---|---|
| Space | 可独立注册、挂载和同步的用户工作区 | Notebook 与 Sync Folder 的能力矩阵、注册表生命周期 |
| Mount | 当前设备上的工作树位置与可用性 | 外部目录、移动端沙盒及离线丢失状态 |
| Resource Ref | Space 标识、仓库相对路径和资源类型组成的引用 | 重命名恢复策略与平台名称冲突处理 |
| Space ID | 与仓库身份关联、与本机路径分离的稳定标识 | 生成算法与用户确认流程 |
| Sync Folder | 不自动纳入笔记/wiki 索引的普通 Git 文件空间 | 允许的预览、索引、忽略和大文件策略 |

以上领域词汇不构成稳定 IPC 或仓库文件格式承诺。URI 语法仅冻结为可测试契约，仍不代表阶段 1 已获实现授权。

### Fixture 覆盖范围

- URI parser fixtures 覆盖合法文件/目录路径、空格、百分号、非 ASCII、NFC/NFD 组合字符与 `~`，以及 `..`、POSIX/Windows 绝对路径、NUL/C0/DEL/C1、非法 UTF-8、未知 scheme/kind、无效 percent-encoding。builder 另有独立非法输入测试。
- `tests/fixtures/space-identity.json` 冻结 Space 身份决策的输入/输出契约：目标缺失、损坏、副本未隔离、身份冲突、幂等、重复 mount/remote、未跟踪、远端可用/不可用、Registry 有身份但工作树缺失、首次分配。阶段 0 由 TS 纯函数 `decideSpaceIdentity` 消费；阶段 1 的 Registry/Router 必须复用同一份 fixtures。
- Registry/router 集成 fixtures 后续还需覆盖未挂载 Space、重命名/移动后的 stale reference 与显式修复。

## Space 身份与复制处置（阶段 0 定稿）

### 仓库侧身份

- `.gitnote/space.json` 只保存 `{"schemaVersion":1,"spaceId":"<26 位 Crockford Base32>"}`，不写本机路径、远端地址、凭证或用户标识。
- 该文件必须被 Git 跟踪且不被 `.gitignore` 排除。写入时显式 `index.add_path(".gitnote/space.json")` 并核验该 blob 进入目标提交 tree；不得依赖 `commit_all` 顺带提交，也不得为此强制添加其他被忽略文件。
- 写入采用临时文件 + 原子 rename；提交失败或中断后，下一次执行必须幂等恢复，不得留下半文件。

### 首次分配（单设备）

- 注册前依次检查：工作树 `.gitnote/space.json` → 远端默认分支同名文件 → 本机 Registry。
- 工作树或远端已有合法 `spaceId`：直接绑定，不生成新 ID。
- 两者都没有时，只有获得用户显式确认的一台设备生成 ID，写入并以 `chore: assign space id` 提交、推送。
- 其他设备在拉取到该提交前不得生成新 ID；检测到本地未提交身份而远端已有身份时，进入 `IdentityConflict` 显式流程。
- 不允许两台设备各自离线生成后自动合并；`DuplicateSpaceId` 只处理「同 ID、不同 mount/remote」，不处理「同逻辑仓库、不同 ID」。

### 副本与远端迁移

- 「这是副本 / 新空间」：必须先确认副本已与源空间远端隔离（改 remote 或换远端），才允许写入新 ID。禁止把 identity-change 提交推回源远端。
- 「同一空间的新设备 / 新位置」：只登记新 mount，不生成新 ID。
- 「同一空间远端迁移」：保留 `spaceId`，走显式 remote 更新流程；remote 不是身份本身，只是辅助提示。
- remote 指纹规范化需覆盖协议、host 大小写、端口、`.git` 后缀与凭据剥离；无 remote、多 remote 或远端暂不可达时不判 `DuplicateSpaceId`。

### Mount 模型

- 每台设备对同一个 `spaceId` 只允许一个活跃 mount。
- 搬移是原子事务：校验新路径 → 写入 Registry → 标记旧路径离线/移除 → 失败回滚。禁止出现「新旧路径同时活跃」的中间态。
- 同一路径重复注册按幂等处理。
- 不同活跃 mount 命中同一 `spaceId` 才标记 `DuplicateSpaceId`；判定只读，不自动合并、不改 ID、不改链接。

### 分支与 checkout

- 身份以仓库级权威 ref 为准：当前工作树存在合法 `space.json` 时以其为准；否则读取默认分支同一路径。
- 非默认分支、orphan、detached/unborn HEAD 缺失该文件时返回 `IdentityUnavailable`，不得仅因工作树缺失就重新生成。
- `pull` 带来的 `spaceId` 变更默认拒绝并进入显式确认流程；clone / fetch 不主动改写本地身份。

### 损坏与恢复

- malformed JSON、未知 `schemaVersion`、无效 `spaceId` 返回 `IdentityInvalid`，只读进入修复入口；不得退化为「缺失后重新分配」。
- Registry 损坏可重建；重建只依赖各仓库 `space.json` 与用户重新绑定，不产生新身份。

### 路径与名称

- 路径移动目标不存在返回 `TargetMissing`，不静默改写引用；跨设备外部重命名不承诺自动推断。
- URI 层大小写敏感且不做 NFC/NFD 归一化；运行时按目录项字节精确匹配。目标文件系统折叠大小写或把不同 Unicode 名称视为同一文件时返回冲突，不打开相近名称。

## Notebook / Sync Folder 首版能力边界（阶段 0 定稿）

| 能力 | Notebook | Sync Folder |
|---|---|---|
| Git clone/fetch/pull/push | 现有能力，需兼容 | 独立仓库与独立同步状态 |
| 笔记语义（Markdown / 富文本） | 支持 | 无：普通文件，不自动创建笔记对象 |
| Wiki、标签、回收站 | 现有能力 | 不启用 |
| 文件 / 目录浏览 | 笔记树与附件 | 原位浏览与只读预览 |
| 搜索 | 标题与正文 | 仅名称、路径、类型、大小与修改时间；正文索引需新 ADR |
| 跨空间 Resource Ref | 可发起与接收 | 可作为文件 / 目录引用目标 |
| 忽略与大文件 | 现有规则 | 遵循仓库 `.gitignore` 与用户选择；预览超限走系统打开器；符号链接不跟随越界 |

变更本表需新增 ADR；它只约束阶段 1 实现，不表示 Sync Folder 已进入产品路线图。

## 基线与退出检查

性能基线沿用 `docs/PERF_BASELINE.md` 的脚本、环境记录与重复测量规则。阶段 0 只扩充尚缺场景：10k 笔记搜索、索引与目录树；包含大附件的 Git 文件夹打开、路径索引与同步；记录设备、系统、构建模式、数据集生成规则、重复次数、中位数及峰值内存。无可比环境时只归档原始结果，不虚构阈值。

跨端证据按下列记录表归档；浏览器 mock 不等同于 Tauri WebView 或真机证据：

| 平台 | 环境/版本 | 流程 | 结果/差异 | 证据位置 |
|---|---|---|---|---|
| Desktop | 待采集 | 现有仓库打开、搜索、同步、冲突恢复 | 待采集 | 待采集 |
| Android | 待采集 | 沙盒仓库打开、离线编辑、恢复同步 | 待采集 | 待采集 |
| iOS | 待采集 | 沙盒仓库打开、离线编辑、恢复同步 | 待采集 | 待采集 |

阶段 0 退出前逐项确认：

- [x] `ARCHITECTURE.md` 清楚区分当前实现与候选目标，不把候选目录写成现状。
- [x] 路线处置：作为独立架构计划推进，不打断现有产品路线图。
- [x] Space/URI ADR 对身份、复制、路径大小写、Unicode、URI 编码和能力矩阵作出明确决定。
- [ ] TS/Rust 可共享的 JSON fixtures 覆盖 URI 合法/非法、Space 身份复制、未挂载与路径移动场景。（URI parser corpus 已扩展到 28 条并通过 TS/Rust 双端验证；复制/未挂载/路径移动属 Registry/Router 场景，阶段 0 冻结其输入/输出 JSON 契约，真实集成执行列入阶段 1 退出条件。）
- [x] 1k/10k 笔记及大附件数据集可重复生成；结果和环境记录已归档。（10k 已完成 3 次重复测量（冷/最小/中位/最大/轮末近似峰值 RSS）；Sync Folder 数据集已定义并实测：1,000 个普通文件 + 5×20 MB；前端 5000 行已记录。）
- [ ] Desktop、Android、iOS 核心流程证据已记录，并标出 Web mock 与原生运行时差异。（当前环境未提供原生设备。）
- [ ] 现有笔记格式兼容测试通过；阶段 0 未产生用户仓库数据迁移。（前端全量测试通过；Rust 全套 452 passed / 0 failed / 8 ignored；Space 身份写入与迁移仍未实现，因此「未产生数据迁移」尚待阶段 1 验证。）

## 阶段 0 验收结论（2026-11-03）

**已完成的契约与证据**

- `ARCHITECTURE.md` 已区分当前实现、候选目标与独立计划状态；`ROADMAP.md` 已记录不插队决定。
- URI 语法、Space ID 语法与复制处置、路径大小写 / Unicode 策略、Notebook / Sync Folder 首版能力边界均已定稿。
- `tests/fixtures/space-uri.json` 作为 TS/Rust 共用 golden corpus；TypeScript 解析/构建 28 条全部通过。
- `tests/fixtures/space-identity.json` 作为 Space 身份决策的共享契约；TS `decideSpaceIdentity` 14 条场景全部通过。
- Rust `space_uri` 测试在实际 crate 的 `x86_64-pc-windows-gnullvm` 测试目标中通过（2 passed，456 filtered）。
- 10k 笔记基准已执行 3 次重复（debug，中位）：搜索 2310.7 ms、首次 Wiki 索引 16354.2 ms、目录树 446.7 ms，轮末近似峰值 RSS 19.8 MiB；Sync Folder 数据集（1,000 文件 + 5×20 MB）扫描中位 1.4 ms、Git status 中位 46.6 ms；环境见 `docs/PERF_BASELINE.md`。

**受环境阻塞、尚未关闭**

- VS Build Tools 安装器下载被网络阻断：`winget` 能找到包，但下载 `vs_BuildTools.exe` 返回 `0x80072f78`；curl 直连 / HTTP / SOCKS 代理与 BITS 均被重置。改用 MSYS2 clang64 / `gnullvm` 后，完整 crate **测试目标**可编译并运行，本地单元测试不再依赖 MSVC；但 `cargo build --lib` 的 `cdylib` 在 gnullvm 下仍因 `__mingw_dll_do_global_ctors` / `atexit` 未定义而失败，完整 Tauri 应用构建仍需 MSVC 或额外链接修补。
- Rust 全量测试：452 passed / 0 failed / 8 ignored（2026-11-04 修复 Windows 路径可移植性与 autocrlf 测试夹具后）。
- 无 Android / iOS 真机或模拟器环境，桌面交互证据也未采集。
- Registry / Router 尚未实现，复制仓库、未挂载与路径移动的集成 fixtures 无法落地。

**关闭所需命令（clang64 / gnullvm，本地验证；发布仍建议 MSVC）**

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

随后把结果补入 `docs/PERF_BASELINE.md`，并按上表记录 Desktop / Android / iOS 证据。在上述项目关闭前，阶段 0 不宣告完成，阶段 1 不启动。

阶段 0 与阶段 1 的验收分工：阶段 0 只冻结不依赖运行时的输入/输出契约（URI fixtures、Space 身份场景 JSON、Registry/Router 预期结果）；真实 Registry/Router 执行这些场景属于阶段 1 退出条件。不得把集成执行作为阶段 0 的前置，也不得用 parser fixtures 替代身份场景。

## 后续路线决策

阶段 0 完成且其余退出项关闭后，启动阶段 1 的实现评估；任何影响产品里程碑容量的工作须先更新 `ROADMAP.md`。独立计划不构成提前引入候选 Space/URI 运行时代码的授权。

## 当前执行记录

- 2026-11-03：决定作为独立架构计划推进；不插队进入 M1–M4。
- 2026-11-03：初次尝试 `pnpm perf:baseline` 时环境无 `cargo`；后续安装 clang64 工具链并补跑 Rust 基准。
- 2026-11-03：前端 5000 行 Markdown 基准通过一次；解析 41.8 ms，软渲染计划 28.5 ms。单次数据仅记为本机观测，不作跨机器阈值判断。
- 2026-11-03：冻结首版 URI 语法并加入 `tests/fixtures/space-uri.json`；前端 16 条 golden cases 通过。Space 身份落盘、副本识别与能力边界随后在本文档定稿，实现仍属阶段 1。
- 2026-11-03：新增 Rust URI parser/builder 与相同 golden corpus 的单测，以及 10k 笔记搜索/首次 Wiki 索引/目录树手动基准。
- 2026-11-03：确认本机 PATH 与常见安装目录均无 Rust 工具链；对 Rust parser 完成静态审查并修正 `ResourceKind` 的按值匹配移动问题（改为 `Copy`），但没有编译证据。
- 2026-11-03：安装 MSYS2 mingw64 的 Rust 1.99.1（host `x86_64-pc-windows-gnu`）与 CMake。UCRT64 的 Rust 包因 `libxml2` ABI 落后（缺 `libxml2-16.dll`）无法启动，已改用依赖完整的 mingw64 环境。
- 2026-11-03：VS Build Tools 安装器下载被网络阻断（`0x80072f78`；直连 / HTTP / SOCKS 代理与 BITS 均失败）。改走 MSYS2 clang64 / `gnullvm`（Rust 1.99.1，LLVM 23.1.3，`lld-link`）。
- 2026-11-03：`space_uri` 测试在实际 crate 的 gnullvm 测试目标中通过（1 passed，456 filtered）；10k 基准实测：search 2505.6 ms、wiki_index 16466.6 ms、tree 483.9 ms。
- 2026-11-03：gnullvm 的 `cargo build --lib` 在 cdylib 链接阶段失败（`__mingw_dll_do_global_ctors` / `atexit` 未定义），因此完整 Tauri 应用构建仍待 MSVC。
- 2026-11-03：Rust 全量测试 436 passed / 14 failed / 7 ignored；失败为既有 Windows 路径分隔符与资产 / 收藏路径假设，与 `space_uri` 无关。
- 2026-11-04：修复 URI 契约缺陷：双端拒绝 Windows 盘符路径（`C:/...` / `C:foo`），TS 与 Rust 统一拒绝 C0/C1/DEL 控制字符，TS builder 对孤立 UTF-16 surrogate 返回 `null`；共享 fixtures 扩展到 28 条。
- 2026-11-04：复核 14 项 Windows 失败：嵌套笔记收藏（`note_favorite_service`）为真实路径键不匹配缺陷，不能仅靠修改测试期望关闭；其余项需 HEAD/工作区对照与原始日志逐项归因。
- 2026-11-04：修复 Windows 路径可移植性：新增 `domain/path.rs`，仓库相对路径 DTO、收藏键、回收站清单、搜索、Wiki 与未链接提及统一输出 `/`；测试夹具固定 `core.autocrlf=false`。Rust 全量 452 passed / 0 failed / 7 ignored。
- 2026-11-04：10k 基准改为 3 次重复（冷/最小/中位/最大）；新增 Sync Folder 数据集（1,000 个普通文件 + 5×20 MB）扫描与 Git status 基准。峰值 RSS 采用每轮结束后的近似采样（仅测试依赖 `sysinfo`），见 `PERF_BASELINE.md`。
- 2026-11-04：CI 新增 `rust-windows` job（`windows-latest` 跑 `cargo test`），补 Windows 单元测试证据；完整 Windows 应用构建仍由 `release.yml` 的 `publish-tauri` 覆盖。该改动尚未推送。
- 2026-11-04：确认 Space 身份策略：单设备首次分配、每设备单活跃 mount、URI 宽松解析 + 规范构建；新增 `tests/fixtures/space-identity.json` 与 TS 纯函数 `decideSpaceIdentity`（14 条场景）。
- 2026-12-03：独立 `/spaces` 页面并入工作台。导航轨「工作台」改用空间图标，移除「空间工作台」入口与设置页入口；同步文件夹的添加、列出与只读浏览统一收敛到工作台，`/spaces` 路由与页面删除。
- 2027-01-02：同步文件夹浏览升级为工作台「左树右内容」：左侧 `SpaceExplorer`（VS Code 风格资源管理器，按需展开目录、文件类型图标），右侧 `SpaceFileViewer`（标签 / 面包屑 / 行号 + 语法高亮；二进制、非 UTF-8、超过 2 MiB 或读取失败时显示文件类型图标与原因）；打开文件状态收敛到 `ui.store` 的 `browsingFilePath`，移动端仅在打开文件时进入详情、返回先回到文件树。

## 阶段 1 授权与首版实现范围（2026-11-23）

用户明确要求实现本架构计划，阶段 1 由此获得实现授权。首版按纵向切片推进，仍不迁移既有笔记仓库注册表，也不改变笔记工作区的 `active_repo_id` 运行模型。

### 已实现

- `domain/space.rs`：Space 类型、Space ID 语法与 ULID 文本编码、`.gitnote/space.json` 严格解析、与 TS 共用 `tests/fixtures/space-identity.json` 的身份决策。
- `repositories/space_identity.rs`：身份文件原子写入、canonical containment、相对路径校验（含 Windows 盘符）。
- `config/spaces.rs`：本机 Space Registry（`app_config_dir/spaces.json`），登记 / 重命名 / 移除 / 活动空间切换均为纯逻辑 + 单测。
- `repositories/git_backend.rs` / `git2_backend.rs`：新增 `commit_paths`（只提交指定路径并核验进入 tree）、`is_path_tracked` 与 `read_remote_file`；身份分配只提交 `.gitnote/space.json`，不扫入其它变更。`read_remote_file` 读取本地已 fetch 的 `origin/HEAD`（回退 `origin/main` / `origin/master`）上的身份文件，使「远端已有身份」时不会生成新 ID，并复用 `PullThenBind` / `IdentityConflict` 决策。
- `services/space_service.rs`：统一 Space 列表（Notebook + Sync Folder）、Sync Folder 登记、显式身份分配（`confirmAssign`）、切换 / 移除 / 重命名。
- `services/space_router_service.rs` 与 `repositories/space_files.rs`：URI 解析、mount 内路径校验、只读目录浏览与文本预览（2 MiB 上限、`.gitignore` 生效、不跟随符号链接）。
- IPC：`space_list` / `space_register_sync_folder` / `space_switch` / `space_remove` / `space_rename` / `space_resolve_uri` / `space_list_entries` / `space_read_file` / `space_pick_directory`。
- 前端：`api/space.api.ts`、`queries/space.queries.ts`。独立 `/spaces` 空间工作台（空间列表、Sync Folder 只读浏览与文本预览、身份分配确认）已于 2026-12-03 并入工作台：工作台侧边栏列出笔记空间与同步文件夹，同步文件夹分组提供「添加同步文件夹」（桌面端，含身份分配确认），点击同步文件夹在工作台主区域只读浏览；导航轨与设置页不再保留独立入口。

### 明确未包含（后续切片）

- 远端身份读取当前只覆盖本地已 fetch 的 `origin` 引用，不触发网络 fetch；远端指纹规范化与 `DuplicateSpaceId(remote)` 判定、身份分配后的自动推送仍未包含。
- 现有笔记仓库迁移到统一 Registry、Notebook 的 Space URI 生成与跨空间链接编辑。
- Sync Folder 的正文搜索、独立同步调度 / 冲突面板与大文件系统打开器。
- Android / iOS 真机证据与完整 Tauri Windows 构建验证仍按阶段 0 剩余项处理。

### 验证

- `pnpm exec tsc --noEmit`、`pnpm lint` 通过。
- Rust `cargo check --lib` 通过；完整单测 468 passed / 0 failed / 8 ignored，其中 Space 相关 31 项覆盖身份 fixture、Registry、身份文件、远端身份读取、路径 containment、目录浏览与 `.gitignore`；前端 1579 passed / 1 skipped。
- 本次改动为 `shared` 影响面；桌面与移动复用同一页面与 IPC，未新增平台分支。

## 影响面

- Desktop Impact：阶段 0 为文档与测量计划；阶段 1 首版新增独立 `/spaces` 页面、导航轨入口与只读 Sync Folder 浏览，不改变笔记编辑与同步链路。2026-12-03 起空间入口与浏览并入工作台：导航轨与设置页移除独立入口，添加入口位于工作台侧边栏，主区域显示只读浏览面板；2027-01-02 起改为左侧资源管理器文件树 + 主区域 VS Code 风格只读文件查看器（无法显示的文件展示类型图标）。
- Mobile Impact：阶段 0 为文档与测量计划；阶段 1 首版复用同一 `/spaces` 页面与 IPC，设置页仓库分区提供入口；未采集真机证据。2026-12-03 起同步文件夹浏览进入工作台详情视图（系统返回回到列表），桌面专属的添加入口在移动端保持隐藏；2027-01-02 起点击同步文件夹在列表页展示文件树，打开文件才进入只读详情、返回先回到文件树。
