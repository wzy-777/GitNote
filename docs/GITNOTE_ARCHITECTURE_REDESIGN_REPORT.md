# GitNote 架构评估与目标架构设计

> 评估日期：2026-11-02  
> 范围：GitNote 当前架构、GitHub 上名称相近及 Git 驱动笔记/文件应用、目标架构与渐进迁移建议。  
> 性质：架构决策研究，不是已批准的实施计划；代码事实来自静态检查，外部产品特征来自其公开官方仓库/文档。阶段 0 执行状态与待决项见 `docs/ADR/0001-multi-space-workbench.md`。

## 执行摘要

GitNote 当前并非缺少架构：React/TypeScript 按 feature 切分、API/IPC 单入口、Rust 的 Command/Service/Repository/Domain 分层、`GitBackend` trait、TanStack Query 服务端状态和桌面/移动壳隔离，已经构成可演进的基础。重构的目标不应是推倒这些边界，而是解决增长后形成的跨域协调复杂度：编辑器同时接入多个业务能力、Git 内容的扫描/索引职责分散、TypeScript 与 Rust 契约镜像、同步冲突与恢复体验，以及架构文档和实际实现间的漂移。

建议跃迁为“多空间仓库工作台”：笔记本与独立 Git 同步文件夹成为并存的一等 Space，由 Space Registry、Resource Router、per-space Git runtime 和多空间调度器管理；笔记通过 `gitnote://space/{space_id}/{relative_path}?kind=file|folder` 稳定引用另一空间中的文件或目录。该架构改变核心领域模型、应用控制流、索引拓扑和工作台信息架构，同时保留可验证的数据格式与安全不变量。设计借鉴 GitJournal 的普通文件所有权、Obsidian Git 的 diff/冲突工作流，以及 SilverBullet 的文件底座扩展思路。[1][2][3][4]

**结论**：目标是全面升级，不是局部重整；实施采取可回退的分阶段替换，避免一次性无保护重写。先固化 Space/URI/兼容契约，再实现多空间注册、双运行时、跨仓库链接图、多仓库同步调度，最后替换现有单活动仓库工作台。保留现有笔记仓库格式、Git 历史、加密边界和平台安全约束。

## 多端发布的技术栈决策

本次重构明确保留 **React + TypeScript + Tauri + Rust**，不迁移 Flutter。全面升级的是 GitNote 的领域模型、运行时、索引、同步调度和工作台信息架构，不是无条件替换 UI 语言与框架。

| 技术 | 目标职责 | 选择理由 |
|---|---|---|
| TypeScript + React | 桌面/移动共享 UI、工作台体验、编辑器集成、View Model 与交互状态 | 当前已有完整产品、编辑器和测试资产；重构状态和资源路由，不承担文件/Git 权威操作 |
| Tauri 2 | 桌面与移动应用壳、WebView 生命周期、插件承载、前后端 IPC/事件通道 | 它是跨端应用框架，不是另一门需替换的语言；继续提供原生打包和 JS/Rust 桥接 |
| Rust | Space Runtime、Git/libgit2、文件/路径安全、同步调度、索引、加密和凭证边界 | 将高风险 IO 与并发集中在强类型原生核心；平台差异通过窄端口适配 |
| Kotlin / Swift | 必须由操作系统提供的 Android/iOS 桥接与生命周期能力 | 作为窄平台适配层，不复制业务规则；后台任务、系统分享、安全存储等按平台验证 |

Flutter + Rust 是可行的“从零设计”候选，但不作为当前重构目标。迁移会替换 React UI、编辑器生态、状态层、测试和 Tauri 前端桥接，不能消除 Git 核心的 Rust/原生边界，也不自动消除 Android/iOS 专属发布与生命周期工作。只有真实设备和发布数据证明 WebView/React 是持续关键瓶颈，且独立试点证明编辑器、无障碍、性能、平台插件与维护成本总体优于现状，才重新评估 Flutter；在此之前不做全量 UI 迁移。

IPC DTO 不依赖 TS/Rust 手工镜像维持一致：新增共享 schema/fixtures 与生成或一致性测试；Rust 对路径、权限和输入做最终验证，前端类型用于开发期约束。发布验证按平台拆分：Windows、macOS、Linux 桌面构建与冒烟，Android 构建及模拟器/真机核心流程，iOS 在 macOS + Xcode 环境构建/签名检查。目标是复用业务核心和 UI，而不是宣称平台完全没有原生代码。

## 评估范围与方法

- 静态阅读 `AGENTS.md`、`docs/ARCHITECTURE.md`、`docs/CODING_STANDARDS.md`，并抽查前端入口、编辑器、API、Rust 同步服务、Git 抽象及锁实现。
- 外部检索优先采用项目官方 GitHub 仓库、官网与官方文档；对同名项目只在可访问的仓库资料范围内描述，不推断未验证的维护状态或成熟度。
- 把证据分为“当前代码/文档事实”“外部项目公开自述”“架构建议”。架构收益是设计预期，应通过后文指标验证，不视为已经测得的结果。
- 未运行项目测试、性能基准或桌面/移动端黑盒流程；本报告不声称现有 CI 当前通过。

## 当前架构基线

### 已有结构

| 层 | 当前职责 | 主要边界 |
|---|---|---|
| React UI | 桌面工作区、移动壳、业务 feature、编辑器与面板 | `pages/workspace/`、`features/`、`components/` |
| 前端数据层 | Query、Zustand、Hook 与平台中立业务调用 | `queries/`、`stores/`、`api/`、`platform/` |
| IPC | 统一 Tauri 调用及错误反序列化 | `src/api/`，前端组件不直接 `invoke()` |
| Rust 应用层 | Commands、用例协调与服务 | `commands/`、`services/` |
| Rust 数据/领域层 | Git/文件 Repository、领域类型与规则 | `repositories/`、`domain/` |
| 平台层 | 桌面、Android/iOS 原生能力差异 | `src/platform/`、`src-tauri/src/platform/` |
| 持久化 | 笔记 Markdown/文件与 Git 仓库；本机 UI 偏好和安全凭证分域存储 | Git 工作树、平台安全存储与本机配置 |

当前依赖方向总体为 View → Hooks/Queries → API → IPC → Commands → Services → Repositories → Domain。Git 实现通过 `GitBackend` trait 与 `git2` 解耦；前端 API 集中、业务按 feature 切分；桌面与移动壳分别组装共享业务。[5][6]

### 已证实的架构优势

- IPC 单入口限制了 UI 对原生层的直接耦合，错误反序列化可集中处理。[5]
- `GitBackend` 抽象允许同步用例使用 mock，降低 Git 网络/仓库行为测试成本。[6]
- 桌面/移动壳和平台能力有明确归属，避免把 hover、safe-area 等交互泄漏进共享业务。[5]
- TanStack Query、Zustand、组件局部状态和 CodeMirror 瞬态状态已有职责约定，有助于避免同一业务状态多份镜像。[6]
- 现有编码规范已覆盖安全边界、测试金字塔、跨端门禁和代码体量约束；新设计应延续这些约束，而不是另起一套标准。[6]

### 主要压力点

1. **编辑器成为跨域集成点。** `NoteEditor` 接线保存、历史、wiki、AI、附件、导出、诊断、加密、导航、上下文菜单和滚动行为。即使部分逻辑已被抽取，编辑器工作流仍是多个 feature 的耦合汇点。[7]
2. **仓库内容读取可能重复。** 搜索文档描述为 Rust 扫描 Markdown；wiki 索引、双链、反向链接、补全、诊断、AI 检索也需要仓库内容。现有文档可见部分查询共享 wiki Query 缓存，但没有足够证据证明所有消费者共享同一增量索引、解析缓存与失效机制。[5]
3. **跨语言契约存在漂移风险。** 提交信息等业务规则在 TypeScript 与 Rust 分别实现。重复规则不是必然错误，但需要契约 fixture、schema 或生成/一致性测试避免静默分叉。[6]
4. **同步的内部阶段不等于可理解的产品状态。** Rust 同步服务已拆分提交、拉取、推送并对特定 pull 网络错误重试；下一步应把本地变更、远端领先、冲突、认证失败、部分成功、取消与恢复明确暴露为状态，而非只呈现“同步中/失败”。[6]
5. **验证与文档证据需要收敛。** 当前设计文档包含大量增量记录，目录、版本基线和验收叙述可能滞后。目录存在和测试文件存在不能证明移动端真机、打包 WebView、Android 文件系统与 Git 行为已经通过。[5][6]

## GitHub 同名与相近项目

数据截止 2026-11-02。表中“可学习点”是对公开资料的架构解读，不代表对项目质量的独立审计。

| 项目 | 与 GitNote 的关系 | 公开特征 | 可学习内容及边界 |
|---|---|---|---|
| mobailabs/gitnote | 精确同名，历史 Git 笔记应用 | 项目描述为基于 Git 的笔记应用，并称不要求用户自行安装 Git。[7] | 名称冲突说明应强化 GitNote 的产品定位与品牌可识别性。当前资料不足以将其实现细节作为架构结论。 |
| wiiznokes/gitnote | 精确同名 Android 项目 | 仓库说明支持本地/远端仓库、克隆、目录浏览与同步；项目资料提及冲突问题。[8] | 移动端必须把冲突恢复、错误可解释性与工作树保护当作核心能力，而非同步边缘场景。README 自述未作独立验证。 |
| skepjandi/gitnotes（GitNotēs） | 近名、移动端 Git 仓库笔记应用 | 项目资料描述以本地 clone 工作树承载多种文本格式、离线编辑和提交/推送流程，并提供同步架构说明。[9] | clone-mode 与多格式文件适合研究；应评估仓库规模、移动端后台限制和冲突策略，不直接照搬其实现。 |
| GitJournal | 同类产品，移动优先 | 官网说明笔记存入用户选择的 Git 仓库，通过标准 SSH 对接 GitHub、GitLab、Gitea，并以 Markdown 为核心。[1] | 把普通文件兼容性、数据所有权与可迁移性明确为产品契约；将仓库供应商视为可替换远端。许可证采用前需单独评估。 |
| Obsidian Git | 同类工作流插件，而非独立 Git 原生应用 | 插件把自动提交/同步、历史、差异与 Git 工作流带入现有 vault；公开文档和仓库包含平台限制与故障说明。[2] | 借鉴可见的 Git 状态、diff、历史及冲突解决交互。插件的运行时和移动限制不能直接推导到 Tauri/Rust。 |
| SilverBullet | 相邻知识管理系统，不以 Git 为核心数据层 | 官方文档将其描述为以用户拥有的 Markdown 文件为基础的可编程知识管理系统；官方资料描述 Rust 服务端与文件/Space API。[3][4] | 借鉴在纯文件底座之上叠加查询、自动化和扩展的方式。不要把它误归为 Git 同步架构。 |
| TriliumNext | 相邻知识库，不是 Git 文件型存储 | 官方架构文档描述客户端/服务端、数据库及同步等系统能力。[10] | 可参考多部署形态、同步与扩展能力；其数据库模型与 GitNote 的文件即数据模型不同，不能直接替换底层。 |
| Memos | 相邻的自托管短记产品 | 官方仓库与文档聚焦时间线式记录、自托管和分享能力。[11] | 仅当 GitNote 扩展快速捕捉/分享工作流时对照；不属于 Git 管理文件的同类架构。 |

### 归纳出的产品/架构模式

- **把 Git 状态做成一等领域模型。** 至少区分 clean、local changes、ahead、behind、diverged/conflict、auth/network error、partial success、cancelled；每个失败状态定义安全恢复动作。
- **文件格式是稳定 API。** 路径规则、Markdown/frontmatter、附件引用、忽略规则、冲突文件命名和导入导出都属于用户数据契约，应有版本化测试样例。
- **区分数据层与同步层。** GitNote 的数据源是工作树中的文件；Git 是版本与远端同步机制。索引可以重建，不能变成第二份权威笔记库。
- **跨端一致的是业务语义，不是平台实现。** 同步状态和错误语义共享，凭证、安全存储、后台任务和系统交互通过平台端口适配。
- **以可恢复性衡量同步质量。** 只看“同步成功率”不足，应额外测量冲突后数据保留率、恢复步骤完成率、静默覆盖数量（目标为零）和部分失败后的重试正确性。

## 目标架构：多空间仓库工作台

### 架构跃迁

本次目标不是在原有单一活动笔记仓库上再叠一层 Service，而是改变核心对象和导航模型：从“应用围绕一个当前笔记仓库运行”跃迁为“应用管理多个可挂载 Git 空间，并在其上提供笔记、文件浏览、搜索和链接能力”。这会改变资源模型、路由、状态所有权、跨仓库寻址、索引拓扑、同步调度和 UI 工作区。现有 React、Tauri、Rust、Git 文件持久化可以作为实现技术保留，但旧的单一仓库中心应用模型不再是目标架构。

### 核心领域对象

| 对象 | 语义 | 持久化位置 |
|---|---|---|
| Space | 用户可见的独立工作空间，拥有唯一稳定 `space_id`、名称、类型与访问策略 | 本机 Space Registry；不进入任何用户仓库 |
| Notebook Space | 以笔记为中心的 Git 仓库；启用笔记解析、双链、标签、回收站等能力 | 用户 Git 仓库；继续兼容现有格式 |
| Sync Folder Space | 独立 Git 仓库，以普通文件/目录管理；不把普通文件自动纳入笔记图谱 | 用户 Git 仓库；独立同步状态与忽略规则 |
| Mount | 当前设备上 Space 的本地工作树位置、可用性和平台能力 | 设备本机配置；移动端仍在沙盒内 |
| Resource Ref | 可寻址资源：`space_id + normalized_relative_path + kind`，kind 为 file/folder | 写入引用它的笔记；不包含本机绝对路径 |
| Link Edge | 笔记到文件/目录的引用关系，包含显示文本及可选锚点 | 笔记正文中的稳定 URI；反向引用索引为可重建数据 |
| Sync Session | 单个 Space 的 Git 同步作业与阶段状态 | 运行态；可从 Git 状态恢复，不作为笔记正文数据 |

Space Registry 是设备本地的挂载目录，不是用户数据的第二权威库。不同设备可为同一 Space 配置不同本地路径；稳定的 `space_id` 随笔记仓库同步，而本机路径、令牌和安全存储状态绝不写入仓库。

### 目标系统图

```text
┌────────────────────────────────────────────────────────────────┐
│                    Multi-Space Workbench                       │
│ Desktop Shell            Mobile Shell           Command Surface │
│ Space Navigator          Single-space stack     Quick Open      │
└──────────────────────────────┬─────────────────────────────────┘
                               │ resource route / typed intent
┌──────────────────────────────▼─────────────────────────────────┐
│                       Experience Runtime                       │
│ Note Editor │ File Browser │ Preview │ Link Resolver │ Search   │
└──────────────────────────────┬─────────────────────────────────┘
                               │ use-case commands / query streams
┌──────────────────────────────▼─────────────────────────────────┐
│                    Application Control Plane                    │
│ Space Registry │ Resource Router │ Link Resolver │ Sync Scheduler│
│ Permissions    │ Event Router    │ Recovery UX   │ Lifecycle      │
└──────────────┬─────────────────────────────┬───────────────────┘
               │ per-space actor             │ derived graph
┌──────────────▼──────────────────────┐  ┌────▼──────────────────┐
│          Space Runtime             │  │ Cross-Space Index     │
│ Notebook Adapter / Folder Adapter  │  │ link edges, metadata, │
│ File Ops │ Git Ops │ Ignore Policy │  │ search routing        │
│ Parse Policy │ Journal │ Lock       │  │ rebuildable only      │
└──────────────┬──────────────────────┘  └────▲──────────────────┘
               │                                │ events
┌──────────────▼────────────────────────────────┴─────────────────┐
│ Platform Ports: filesystem, secure store, lifecycle, notifications│
└──────────────────────────────┬─────────────────────────────────┘
                               │
             Notebook Git Repos + Sync Folder Git Repos
```

### 相比既有架构的结构性变化

| 维度 | 既有模型 | 全面升级后的模型 | 变化性质 |
|---|---|---|---|
| 核心运行对象 | 活动笔记仓库；可绑定多个笔记仓库但工作区切换到其中一个 | 多个 Space 同时注册；Notebook 与 Sync Folder 是不同一等类型 | 领域模型重做 |
| 文件夹含义 | 笔记仓库内部目录，组织笔记与附件 | 既可为 Notebook 内部目录，也可为独立 Git 仓库 Space | 资源层级升级 |
| 应用状态 | 活动仓库选择驱动大部分查询与编辑上下文 | 路由携带 `space_id`，Query/cache/sync actor 按 Space 分区 | 状态拓扑重做 |
| 文件能力 | 普通文件主要作为笔记附件导入仓库 | 同步文件夹支持普通文件/目录原位浏览、预览、打开和 Git 管理 | 产品能力重做 |
| 链接 | wiki link 主要解析当前笔记仓库，附件引用在仓库内 | 统一 Resource URI，可从笔记跨 Space 指向文件或目录 | 寻址协议新增，旧链接兼容 |
| 索引 | 笔记仓库内搜索/wiki 索引 | 每个 Space 独立内容索引；跨 Space Link Graph 只存派生边与路由元数据 | 索引拓扑重做 |
| 同步 | 面向活动笔记仓库的同步流程 | 每个 Space 独立 Git actor/状态机；调度器限制并发、暂停/恢复 | 任务模型重做 |
| 安全/隐私 | 凭证不出前端，仓库安全约束 | 新增 Space 级授权、跨 Space 链接解析权限、预览信任与安全提示 | 威胁模型扩展 |
| 前端入口 | 工作区围绕笔记编辑体验 | Space Navigator + Resource Router + Notebook/File Browser 双工作面 | 信息架构重做 |

因此，该方案保留的是技术底座和数据不变量，不是原有架构的简单改名。按逻辑设计变化范围评估，领域模型、应用控制流、索引和 UI 信息架构均需重做；这不是可以安全量化成单一“相似分数”的工程指标。建议按上述结构性变化验收，而不是以抽象层数量或代码行数作为“大改”证明。

### 跨仓库文件与文件夹链接协议

**规范 URI**：`gitnote://space/{space_id}/{encoded_relative_path}?kind=file|folder`。URI 不含仓库 URL、绝对路径、token 或用户名。`space_id` 在首次注册 Space 时生成，并持久化在本机 Registry 与对应仓库的 `.gitnote/space.json`；复制仓库时检测重复 ID 并提示“这是副本/新空间”，用户确认后才重新生成 ID。路径使用 `/` 分隔、UTF-8 percent-encoding、规范化大小写策略；拒绝绝对路径、`..` 穿越、NUL、符号链接越界及未知 scheme。

示例：

```markdown
[部署手册](gitnote://space/01J00000000000000000000000/ops/deploy.pdf?kind=file)
[运行手册目录](gitnote://space/01J00000000000000000000000/runbooks?kind=folder)
```

- 激活链接时 Resource Router 先解析 Space，再检查本机 Mount 和授权，最后按资源类型打开文件预览/系统打开器或文件浏览器并定位目录。
- 链接目标尚未挂载时显示“关联/克隆此空间”；Space 未找到时显示可恢复的失效引用；目标已删除时提供重新定位或移除引用。不得静默改写链接。
- 路径重命名/移动先以 GitNote 维护的 resource identity sidecar 或 Git 路径变更 journal 更新反向图；对于仅靠路径可寻址且目标仓库在另一设备被外部重命名的情况，明确显示 stale link，提供搜索修复，不承诺神奇地推断移动。
- `kind` 防止文件/目录歧义；不需要末尾斜杠作语义判定。锚点可用 `#L42` 或 `#heading-id` 扩展，但普通二进制文件不支持文本锚点。
- Markdown 普通相对链接继续按当前仓库语义解析；跨 Space 必须使用 `gitnote://` 稳定 URI，避免把本机路径或未经验证的 URL 当作仓库身份。
- 移动端若目标 Space 未克隆，不隐式下载大仓库；先显示空间大小/远端来源等可得信息并经用户确认。
- 分享笔记时 URI 可在其他设备解析的前提是该设备具有相同 Space ID 的仓库注册/关联；否则保持可读链接文本并呈现关联提示。

### 目标模块边界

| 模块 | 核心职责 | 可删除/重建数据 |
|---|---|---|
| Space Registry | Space ID、类型、展示名、Remote 指纹、Mount 状态、设备偏好 | Registry 可由用户重新绑定；凭证不在其中明文存储 |
| Resource Router | URI 解析、路径规范化、权限与挂载检查、打开意图分发 | 无持久权威状态 |
| Space Runtime Actor | 对单个工作树串行化写入，管理文件/Git 操作、取消、后台任务与锁 | 运行态可从文件系统/Git 恢复 |
| Notebook Adapter | Markdown/`.gitnote`、frontmatter、wiki、回收站、笔记生命周期 | 索引可重建；现有用户文件格式保留 |
| Folder Adapter | 普通文件浏览、MIME/预览策略、忽略规则、Git 变更/差异 | 缩略图/预览缓存可删除 |
| Sync Scheduler | 多 Space 作业队列、并发限制、前后台生命周期、退避与公平调度 | 作业状态可从各仓库状态恢复 |
| Per-Space Index | 笔记解析或文件元数据/路径索引，隔离权限与更新序列 | 全部可重建 |
| Cross-Space Link Graph | 笔记引用到 Resource Ref 的边、反向引用及失效边 | 全部从笔记 URI 重建 |
| Preview Broker | 按文件类型/大小/信任策略选择内置预览或系统打开；隔离不可信内容 | 缓存可重建 |
| Platform Ports | 沙盒文件访问、安全凭证、系统打开器、后台任务 | 平台实现各自管理 |

### 关键流程

**增加同步文件夹**：用户选择“添加空间 → 同步文件夹”，创建新远端 Git 仓库或克隆现有仓库；注册为 `SyncFolder Space` 并分配 `space_id`；桌面挂载到应用管理的本地仓库目录，移动端克隆至应用沙盒；该 Space 独立进入文件浏览器与 Sync Scheduler，不污染笔记索引。

**从笔记插入跨 Space 引用**：编辑器的资源选择器展示已挂载 Space 及文件/目录树；用户选择目标后生成相对路径 URI；URI 写入笔记仓库并随笔记同步。Link Graph 接收变更事件更新派生边，未挂载目标仍保留可解析的稳定引用。

**激活跨 Space 引用**：解析 scheme 与 Space ID → 校验路径和资源类型 → 检查当前设备 Mount/权限 → 打开目标或显示克隆/关联/修复状态。每个步骤返回结构化结果；任何失败均不改变笔记正文。

**多空间同步**：Scheduler 按前台/用户触发优先级调度；同一 Space 只允许一个写事务，不同 Space 按设备能力限制并行数；暂停、取消与应用生命周期均可观测。网络凭证按远端 host 从 SecureStore 注入 Git Adapter，不进入 Query、日志或 URI。

**跨空间搜索**：用户可选搜索范围（当前 Space/所选 Spaces/全部已挂载 Spaces）；Notebook 对正文全文检索，Sync Folder 默认只索引文件名、路径、类型和可选文本预览，二进制内容不默认全文提取。索引隔离，查询结果携带 Space ID 与资源类型。

## 修改前后对比

| 维度 | 当前基线 | 目标架构 | 预期收益与验证方式 |
|---|---|---|---|
| 前端集成 | feature 结构明确，但编辑器/工作区承担多域接线 | Feature View Model + Application Use Case；壳只组装 | 编辑器依赖数与跨 feature import/回调数量下降；用依赖图与变更触达文件数比较 |
| 仓库解析 | 多种功能都消费文件信息，统一增量索引覆盖范围未证实 | Workspace Kernel 统一变更事件和派生索引 | 减少重复扫描、保证失效一致；用 1k/10k 笔记冷/热查询和编辑后索引延迟基准验证 |
| 同步 | Rust 内部分阶段实现，UI/产品状态模型可继续增强 | 显式状态机 + 阶段结果 + 恢复动作 | 减少状态歧义和数据丢失风险；注入冲突、断网、取消、部分成功进行故障矩阵测试 |
| 跨语言规则 | 部分规则由 TS/Rust 分别实现 | DTO/schema/fixture 契约测试，业务规则指定唯一权威层 | 减少语义漂移；对同一 fixtures 运行 TS 与 Rust 验证 |
| 平台边界 | 已有双壳与 platform 目录 | 共享 use case/状态语义，平台端口收敛原生差异 | 降低移动/桌面行为偏差；同一验收场景覆盖桌面、Android、iOS，差异项显式列出 |
| 架构文档 | 活文档较详尽但增量内容多，存在漂移信号 | ADR + 当前架构图 + 可自动校验依赖规则 | 新成员和改动评审能区分现状/目标/历史决策；CI 检查边界规则与目录清单 |
| 测试证据 | 有单测、mock E2E 与平台门禁规范，运行证据需按变更收集 | 契约、故障注入、性能基线和端到端场景组成证据链 | 重构风险可量化；每阶段保留旧/新路径对照与真实设备验证 |

这些收益均为待验证的目标，不是现状测量值。首阶段应采集基线，再确定可接受阈值。

## 迁移路线与退出标准

### 阶段 0：领域与兼容契约冻结

- 对齐 `ARCHITECTURE.md` 目录、当前版本/状态和代码所有权；把现状图与目标图分开。
- 建立 Space、Mount、Resource Ref、Space ID 复制/冲突、URI 语法和 Notebook/Sync Folder 能力矩阵 ADR；定义路径大小写与 Unicode 规范化策略。
- 建立 1k、10k 笔记规模（PRD 已列出 1000 篇交互目标）和含大附件的同步文件夹数据集，测打开、搜索、索引、同步耗时与内存。
- 收集桌面、Android、iOS 的核心流程证据；记录 Web mock 与 Tauri WebView/真机环境的差异。
- 退出标准：Space/URI golden fixtures 覆盖复制仓库、未挂载和移动路径；基准可重复；现有笔记仓库格式兼容测试通过。

### 阶段 1：Space Registry 与资源路由骨架

- 建立 IPC DTO、Space Registry 与 Resource URI 集中契约；TS/Rust 共用 JSON fixtures/schema 校验。
- 引入并行注册表，把现有笔记仓库映射为 Notebook Space；添加 Sync Folder Space 的 clone/create、注销（不删除数据）与可用性状态。
- 实现只读 Resource Router 和 Space Navigator，不改变现有笔记主流程；实现路由权限、路径安全与未挂载提示。
- 退出标准：旧笔记仓库自动映射且不改格式；重复 Space ID 可识别；跨端 URI fixtures 一致；注册表损坏可恢复。

### 阶段 2：双运行时与文件浏览器

- Notebook Runtime 与 Folder Runtime 各自实施 Git/文件策略，但共享 Space 生命周期、事件、锁和取消接口。
- 落地 Folder Browser、文件/目录选择器、只读预览与系统打开器；定义忽略规则、超大文件、二进制、符号链接和敏感文件策略。
- 建立 per-space 索引与变更日志；先 shadow compare，再切换搜索/wiki/目录消费者；Sync Folder 默认只索引路径/元信息。
- 退出标准：增删改名与外部 Git 更新正确刷新；两类索引隔离；大文件不阻塞 UI；全量重建可靠。

### 阶段 3：跨 Space 链接与知识图

- 编辑器资源选择器可从已挂载 Sync Folder 选择文件或目录并插入稳定 URI；实现激活、回链、反向引用和失效链接面板。
- 实现 Space 缺失、资源删除/移动、重复 ID、权限拒绝、路径逃逸和跨端克隆提示等恢复状态。
- 将每 Space 索引事件输入 Cross-Space Link Graph；图只存派生引用；全文搜索范围由用户明确选择。
- 退出标准：笔记到另一设备后链接可解析或明确提示关联；空间未挂载不丢引用；kind 不混淆；路径安全测试通过。

### 阶段 4：多空间同步调度与恢复

- 为每个 Space 建立独立同步 actor；Scheduler 实现有界并发、用户优先级、前后台暂停/恢复与 per-space 状态。
- 将冲突、部分成功、取消恢复对 Notebook 与 Folder 策略化；禁止静默覆盖、强推和跨 Space 错误传播。
- 添加多仓库并发、凭证隔离、磁盘满、应用暂停和网络切换故障注入。
- 退出标准：单 Space 失败不污染其他 Space；测试矩阵内本地修改保留率 100%；重试/恢复可重复验证。

### 阶段 5：工作台替换与旧架构退役

- 用 Space Navigator、资源路由和双工作面替换活动笔记仓库驱动导航；保留已有快捷键和常用路径映射。
- 按 use case 拆开 NoteEditor 的保存/链接/预览编排；桌面/移动使用独立壳与交互，共享资源语义。
- 分批启用新工作台，保留回退；笔记格式、链接、同步结果对照一致后，移除旧单活动仓库状态路径。
- 退出标准：桌面、Android、iOS 完成添加两类 Space、插入跨 Space 文件/目录链接、离线使用和冲突恢复端到端测试；完整门禁通过。

## 质量指标与决策门槛

| 指标 | 建议观测方式 | 决策用途 |
|---|---|---|
| 首次打开/全文搜索/双链查询延迟 | 固定数据集、冷/热缓存、桌面与移动分别测量 | 决定是否需要持久化索引或额外并发优化 |
| 单次文件变更后的索引刷新范围与耗时 | 记录受影响文件数、解析数、Query 更新延迟 | 判断增量失效是否真正避免全库扫描 |
| 同步恢复成功率与数据保留 | 故障注入矩阵；核对本地/远端提交及文件哈希 | 证明冲突路径没有静默覆盖 |
| 跨域变更触达面 | 统计一项 feature 变更涉及的业务文件/层数 | 观察编辑器和壳是否仍为耦合热点 |
| 契约一致性 | TS/Rust fixtures、DTO 兼容测试 | 阻止 IPC 与错误语义漂移 |
| 平台行为一致性 | 桌面、Android、iOS 核心旅程验收记录 | 区分共享故障与平台适配故障 |
| 架构文档准确度 | CI 检查目录链接、ADR 编号与边界规则 | 降低新旧设计混淆 |

阈值应由阶段 0 的现状数据和产品目标共同确定，不在没有测量时编造性能提升百分比。

## 主要风险与反方检验

- **抽象过度风险**：Workspace Kernel 可能演化成巨大服务。对策是以单一能力/用例拆端口，禁止“万能仓库服务”；用依赖图和职责审查约束。
- **索引一致性风险**：文件变更事件可能遗漏外部编辑或崩溃窗口。对策是启动时校验/全量重建、文件 watcher 防抖、周期性轻量一致性扫描；索引永不作为正文权威。
- **重构引入数据风险**：同步状态机变更可能改变 merge/commit 顺序。对策是旧路径 shadow compare、仓库副本故障注入、真实远端测试仓库与提交/文件哈希核验。
- **SQLite 过早引入风险**：增加迁移、锁、损坏恢复和移动端复杂度。对策是先基准与接口，只有内存/文件索引无法满足目标时才 ADR 决策。
- **跨端抽象削弱体验风险**：强求完全一致可能忽视移动生命周期与桌面高效操作。对策是统一业务状态和数据语义，不统一布局、快捷键、后台能力与交互手势。
- **竞品借鉴偏差**：公开 README 描述不等于实现质量或当前维护状况。对策是将外部案例作为设计问题来源，而不是直接复制实现；涉及许可证的代码/依赖需单独审查。

## 建议决策

1. 批准以“多空间仓库工作台”为目标态：Notebook 与独立 Git Sync Folder 成为并存的一等 Space，不再以活动笔记仓库作为全局中心。
2. 按六阶段迁移，先建立 Space/URI 契约和数据基线，再做 Registry/Router、双运行时、跨空间链接、多仓库同步调度，最后替换主工作台；不做无回退的一次性重写。
3. 跨空间文件和目录链接是核心架构能力，不是后置 UI 功能；必须随 Space ID、路径协议、链接修复、权限和跨端验收一起交付。
4. 保留 React/Tauri/Rust、Git 工作树作为用户数据、现有笔记文件格式、加密与凭证安全原则；它们是底座和不变量，不意味着目标架构仍是原来的单仓库运行模型。
5. 每阶段以真实数据兼容、URI 安全、同步故障注入、性能基准和桌面/Android/iOS 黑盒结果验收。

## 来源

### 项目内一手材料

- [5] GitNote `docs/ARCHITECTURE.md`：技术选型、分层职责、依赖方向、目录结构、搜索与索引描述。
- [6] GitNote `docs/CODING_STANDARDS.md` 与 `AGENTS.md`：状态边界、安全红线、测试和跨端门禁。
- [7] GitNote `src/features/note/components/NoteEditor.tsx`：编辑器与业务能力集成现状；`src/api/client.ts`：IPC 单入口。
- [8] GitNote Rust `src-tauri/src/services/sync_service.rs`、`src-tauri/src/repositories/git_backend.rs`、`src-tauri/src/commands/git/repo_lock.rs`：同步阶段、Git 抽象和写锁。

### 外部官方项目资料

- [1] GitJournal 官方网站，Git + Markdown、标准 SSH 与 Git 托管服务：https://gitjournal.io/
- [2] Obsidian Git 官方仓库：https://github.com/Vinzent03/obsidian-git ，插件文档：https://publish.obsidian.md/git-doc
- [3] SilverBullet 官方文档：https://docs.silverbullet.md/
- [4] SilverBullet 官方仓库：https://github.com/silverbulletmd/silverbullet
- [7] mobailabs/gitnote：https://github.com/mobailabs/gitnote
- [8] wiiznokes/gitnote：https://github.com/wiiznokes/gitnote
- [9] skepjandi/gitnotes：https://github.com/skepjandi/gitnotes
- [10] TriliumNext 官方架构文档：https://docs.triliumnotes.org/developer-guide/architecture ，仓库：https://github.com/TriliumNext/Trilium
- [11] Memos 官方仓库：https://github.com/usememos/memos ，文档：https://usememos.com/docs

## 证据边界

GitHub 搜索与官方页面能确认项目定位和其公开声称的功能，但无法仅凭 README 证明活跃度、缺陷率、性能或同步安全性。报告没有把外部星数、提交频率、性能数字或用户规模作为决策依据。GitNote 当前基线同样是静态抽查结论；目标架构中 Space URI、重复 ID 处理和路径规范化属于设计建议，实施前应以 ADR 固化，并由阶段 0 的契约、威胁建模和跨端黑盒测试校正。
