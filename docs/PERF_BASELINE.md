# 性能基准（M1-E4-T3）

> 手动运行、只记录数字，不把机器差异写死进 CI 阻断。用于回答两个问题：
> ① 当前版本是否满足大仓库可用性阈值；② 本次改动是否让关键链路明显变慢。

## 如何运行

```bash
pnpm perf:baseline
```

- Rust 部分：`cargo test perf_baseline -- --ignored --nocapture`（debug 构建，用于同机对比）。
- 前端部分：`vitest run --mode perf src/features/note/softRender/perf.test.ts`（输出 5000 行解析与软渲染计划耗时）。
- 需要绝对性能数字时用 release 构建：`cargo test --release perf_baseline -- --ignored --nocapture`。

## 基准环境（2026-09-10）

| 项目 | 值 |
|---|---|
| 设备 | Apple M4 Pro |
| 内存 | 24 GB |
| 系统 | macOS 26.6.2 (25G83) |
| Rust | 1.96.0 |
| Node.js | v26.7.0 |
| pnpm | 10.33.0 |
| 构建 | debug（`cargo test` 默认） |

## 基线结果

### Rust

| 基准 | 场景 | 耗时 | 阈值 | 结论 |
|---|---|---|---|---|
| `search_1000` | 1000 篇笔记全文搜索 | 33.3 ms | < 100 ms | ✅ |
| `first_wiki_index_1000` | 1000 篇首次构建 Wiki 索引 | 38.0 ms | < 100 ms | ✅ |
| `tree_1000_notes` | 1000 篇目录树构建 | 5.3 ms | < 100 ms | ✅ |
| `write_read_5000_lines` | 5000 行笔记写入 + 读取 | 0.4 ms | < 200 ms | ✅ |
| `batch_import_1000` | 批量导入 1000 篇 | 156.2 ms | < 1000 ms | ✅ |
| `asset_import_20mb` | 导入 20 MB 附件 | 3.9 ms | < 500 ms | ✅ |
| `sync_status_300_commits` | 300 提交仓库同步状态查询 | 11.4 ms | < 200 ms | ✅ |

### 前端

| 基准 | 场景 | 耗时 | 阈值 | 结论 |
|---|---|---|---|---|
| `softrender_parse_5000_lines` | 5000 行 Markdown → Lezer 语法树 | 16.0 ms | < 100 ms | ✅ |
| `softrender_plan_5000_lines` | 5000 行 → 软渲染计划（marks/hides/widgets） | 9.4 ms | < 100 ms | ✅ |

### 手动验收项

| 项目 | 场景 | 阈值 | 测量方式 |
|---|---|---|---|
| 冷启动到可编辑 | 已克隆仓库，二次启动 | < 2 s | 手动：`pnpm desktop:run` 或安装包启动，秒表 / 录屏逐帧 |
| 1000 篇目录交互 | 展开、滚动、切换笔记 | < 100 ms 感知延迟 | 手动：真实仓库操作，主观 + DevTools Performance |

## 回归判断

1. **先看阈值**：任一硬阈值超标即视为回归，需定位到具体基准。
2. **再看同机对比**：与上表同机重跑，耗时回退 > 20% 记为可疑，连续 3 次取中位数确认。
3. **区分构建模式**：上表为 debug；release 数字通常更低，禁止跨模式比较。
4. **记录归档**：每次重要改动后在本文件追加一行「日期 / 版本 / 关键数字」，不做 CI 阻断。

## 已知限制

- debug 构建包含未优化代码与调试符号，绝对值仅用于同机回归，不作为发布验收。
- 冷启动与目录交互依赖真实仓库与人工操作，未纳入自动化基准。
- 基准在空载机器上运行；后台负载会显著影响数字，重跑前请先静默机器。

## 多空间重构阶段 0 扩展

阶段 0 沿用本文件既有命令、环境记录和回归判断，不改变 CI 阻断策略。补充采集前先固定数据集生成器、目标设备、构建模式与重复次数；报告中分别记录冷/热结果及峰值内存，不跨设备或构建模式比较。

| 数据集 | 场景 | 记录项 | 状态 |
|---|---|---|---|
| 10k Markdown 笔记 | 搜索、首次 Wiki 索引、目录树 | 耗时、峰值内存、设备与构建模式 | 已采集（debug，见下表） |
| Sync Folder + 大附件 | 首次打开、路径/元数据索引、同步 | 耗时、峰值内存、文件数/字节数、设备与构建模式 | 已采集（debug，见下表；峰值内存未采集） |

### 10k 基准实测（2026-11-04，3 次重复）

| 项目 | 值 |
|---|---|
| 设备 | Intel Core i5-11300H，4 核 / 8 线程，15.8 GB |
| 系统 | Windows 11 Pro 10.0.26200 |
| 工具链 | Rust 1.99.1，host `x86_64-pc-windows-gnullvm`，LLVM 23.1.3 |
| 构建 | debug（`cargo test` 默认 test profile） |
| 数据集 | 10,000 篇 Markdown（`notes/NNNN.md`，含标题、tag、content） |
| 重复次数 | 3（同一数据集；第 1 轮为冷，后两轮为热） |

| 基准 | 冷启动 | 最小 | 中位 | 最大 | 近似峰值 RSS |
|---|---|---|---|---|---|
| `search_10000` | 2426.3 ms | 2294.8 ms | 2310.7 ms | 2426.3 ms | 16.4 MiB |
| `first_wiki_index_10000` | 16354.2 ms | 16317.0 ms | 16354.2 ms | 17391.7 ms | 19.8 MiB |
| `tree_10000_notes` | 446.7 ms | 423.1 ms | 446.7 ms | 484.8 ms | 19.8 MiB |

debug 构建下 10k 首次 Wiki 索引中位约 16.4 s、全文搜索中位约 2.3 s、目录树中位约 0.45 s。该数据仅作同机同构建模式回归基线，不与 macOS 或 release 数据横向比较；10k 场景的产品阈值需结合 release 数据与交互目标另行确定。

**峰值口径**：RSS 在每轮测量结束后采样一次，是轮末近似值，不是采样周期内的绝对峰值；测试依赖为仅 dev 使用的 `sysinfo`（只启用 `system` 特性）。

### Sync Folder 数据集实测（2026-11-04，3 次重复）

| 项目 | 值 |
|---|---|
| 数据集 | 1,000 个 1 KB 普通文件 + 5 个 20 MB 附件，共 105,881,600 字节 |
| 构建 | debug |
| 重复次数 | 3（同一数据集；第 1 轮为冷，后两轮为热） |

| 基准 | 冷启动 | 最小 | 中位 | 最大 | 近似峰值 RSS |
|---|---|---|---|---|---|
| `sync_folder_scan`（递归目录 + 元数据） | 1.8 ms | 0.9 ms | 1.4 ms | 1.8 ms | 14.4 MiB |
| `sync_folder_git_status`（提交后状态查询） | 46.4 ms | 46.4 ms | 46.6 ms | 53.5 ms | 19.5 MiB |

`sync_folder_scan` 只遍历目录项并读取元数据，不读取附件内容，因此耗时不随 100 MB 附件体积线性增长。数据集写入耗时 527.2 ms，仅记录生成成本，不作为产品指标。

Desktop、Android、iOS 的真实 WebView/设备证据与数据集定义归档在 `docs/ADR/0001-multi-space-workbench.md`；浏览器 mock 结果不得标记为原生平台基线。

## 记录

| 日期 | 版本 | 关键数字 | 备注 |
|---|---|---|---|
| 2026-09-10 | v0.24.12+ | search_1000 33.3 ms · tree_1000 5.3 ms · asset_20mb 3.9 ms · sync_status 11.4 ms · softrender 16.0+9.4 ms | 首次建立基线（M1-E4-T3） |
| 2026-11-03 | v0.59.0 工作区 | softrender 41.8+28.5 ms | Windows 工作区，Vitest perf mode；Rust 基准因 `cargo` 不可用未运行，单次结果不与 macOS 基线横向比较 |
| 2026-11-03 | v0.59.0 工作区 | search_10000 2505.6 ms · wiki_index_10000 16466.6 ms · tree_10000 483.9 ms | Windows 11 / i5-11300H / clang64 gnullvm debug；仅同机基线，不与 macOS 数据比较 |
| 2026-11-04 | v0.59.0 工作区 | search_10000 median 2310.7 ms · wiki_index_10000 median 16354.2 ms · tree_10000 median 446.7 ms · sync_folder_scan 1.4 ms · sync_folder_git_status 46.6 ms · peak RSS 19.8 MiB | 3 次重复；Windows 11 / i5-11300H / clang64 gnullvm debug；RSS 为轮末近似 |
