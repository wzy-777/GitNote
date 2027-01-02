# GitNote — 架构文档 (ARCHITECTURE)

> 版本：v0.2 · 状态：已确认 · 维护：架构师
> 本文档为活文档。任何技术选型或分层规则的变更必须先更新本文档。

## 0. 工程基线

- **包管理器：pnpm**（前端 workspace 唯一包管理器，禁止混用 npm/yarn）。
- **常用脚本**：
  - `pnpm desktop:run` — 开发模式运行桌面应用（`tauri dev`，前端热更新 + Rust 增量编译）
  - `pnpm desktop:build` — 编译 Release 可执行文件，不打安装包（`tauri build --no-bundle`，用于快速验证）
  - `pnpm desktop:bundle` — 编译并产出各平台安装包（`tauri build`，dmg/msi/deb 等）
  - `pnpm build` / `pnpm test` / `pnpm lint` — 前端构建 / 单测 / 静态检查（CI 门槛）
- **CI 门禁：`.github/workflows/ci.yml`**（`push` 到 `main` / 所有 `pull_request`）并行跑三个 job：
  - `frontend` — `pnpm install --frozen-lockfile && pnpm build && pnpm test && pnpm lint`
  - `e2e` — `pnpm install --frozen-lockfile && playwright install chromium && pnpm test:e2e`
  - `rust` — 装 Linux WebKit 依赖后 `cargo test --manifest-path src-tauri/Cargo.toml --locked`
  - 发布流程（tag 触发、签名、产物上传）见 `.github/workflows/release.yml`。
- **依赖版本策略：一律使用最新稳定版**（`^latest`），升级后必须通过 `pnpm build && pnpm test && pnpm lint` 与 `cargo test` 全量验证。
  - 唯一例外：`typescript` 锁定 `~6.0`——typescript-eslint 8.x 尚不支持 TS 7.x 编译器（见 typescript-eslint#10940），待其支持后立即升级。
- Rust 依赖同样使用最新 stable major（tauri 2 / git2 0.20 / thiserror 2 / aes-gcm 0.10）。

## 1. 技术选型

| 层 | 选型 | 理由（为何最适合 AI 高频修改） |
|---|---|---|
| 跨平台壳 | **Tauri 2** | 一套代码覆盖 macOS/Windows/Linux/iOS/Android；Web 前端 + Rust 后端边界清晰；包体小、性能好 |
| 前端框架 | **React 19 + TypeScript (strict)** | 当前实际依赖版本；`strict` 让 AI 改动被编译器即时校验 |
| 构建 | **Vite** | 快，配置声明式 |
| 编辑器 | **CodeMirror 6（Markdown 软渲染）+ TipTap（真富文本）** | CodeMirror 模块化按需引入、Markdown 语法树成熟，基于 decoration 软渲染实现 Typora 式 WYSIWYG；TipTap（ProseMirror）提供 Notion 式所见即所得块编辑；按笔记类型（`.md` / `.gitnote`）路由，两者共享保存 / 索引 / Git 链路 |
| 样式 | **Tailwind CSS 4（CSS-first 配置）+ CSS Variables** | 原子类声明式，设计 Token 集中管理（`src/styles/tokens.css` + `@theme` 映射） |
| Git 引擎 | **Rust 后端 `git2` (libgit2)** | 完整离线 Git 能力（commit/pull/push/merge），移动端可用 |
| 前后端桥 | **Tauri Commands (IPC) + `serde`** | Rust 强类型入参/出参，TS 侧镜像类型，双向类型安全 |
| 托管平台接入 | **PAT + 平台 REST API（GitHub / Gitee，可扩展）** | 仅用于凭证校验、建仓与读取账号仓库列表；数据同步走纯 Git 协议。平台差异收敛在 `domain/hosting.rs` + `services/hosting/*` |
| 软件更新 | **Tauri updater + 公开分发仓库（GitHub / Gitee Releases）** | 独立 `GitNote-Releases` 公开资产仓库，源码仓库可私有；`latest.json` 与安装包使用同一签名密钥，客户端内置公钥校验并支持镜像回退 |
| AI | **可插拔 Provider + 模型目录：OpenAI 兼容 API + Ollama（本地）** | 尊重本地优先与数据主权；Provider 与模型分层管理，支持多连接、多模型、启停和默认模型；统一 OpenAI 兼容 `chat/completions` 协议，HTTP 复用 `ureq`；API Key 按 Provider 经 `SecureStore` 存储，前端拿不到明文 |
| MCP 服务端 | **内嵌 `tiny_http` Streamable HTTP + Bearer Token（仅桌面端）** | 外部 Agent 通过标准 MCP 操作本地笔记；只监听 `127.0.0.1`，复用现有 Note/Service/写锁/草稿守卫/加密会话；同时兼容 MCP `2026-07-28` 与 `2025-11-25` 等旧版 initialize 客户端 |
| 前端状态 | **Zustand（全局 UI 态）+ TanStack Query（服务端/Git 态）** | 轻量、无样板、职责边界清晰 |
| 凭证 | **SecureStore 抽象 + 平台分流存储** | iOS Keychain / Android Keystore（`keyring` 插件）；桌面端为 AES-256-GCM 加密文件（密钥与密文同存 app_config_dir，0600 权限）；登录态布尔标记可落盘到 app config |
| 测试 | **Vitest + React Testing Library + `cargo test`** | 前后端同构的快测试 |

**核心架构决策**：所有 Git / 文件 IO 放在 Rust 层，前端只做「纯 UI + 状态编排」。
收益：(1) 前端 100% 可在 Vitest/jsdom 中测试；(2) AI 修改前端永远触碰不到高风险原生层；
(3) Git 行为收敛在 Repository 层，可单测、可替换。

## 2. 当前系统架构

本节及后续第 3–6 节描述当前已实现架构，不代表多空间目标态。候选目标与阶段状态见 `docs/ADR/0001-multi-space-workbench.md` 和 `docs/GITNOTE_ARCHITECTURE_REDESIGN_REPORT.md`。现有 `active_repo_id` 单活动仓库运行模型仍是笔记工作区的实现事实与兼容基线。

阶段 1 首版（2026-11-23）新增了多空间基础模块：`domain/space.rs`、`repositories/space_identity.rs`、`repositories/space_files.rs`、`config/spaces.rs`、`services/space_service.rs`、`services/space_router_service.rs` 与 `commands/space/`。独立 `/spaces` 页面已于 2026-12-03 并入工作台：工作台侧边栏在目录树根显示当前 Git 仓库名，并在树下方直接列出「笔记空间」与「同步文件夹」，同步文件夹分组标题旁提供「添加同步文件夹」（桌面端，含身份分配确认）；点击同步文件夹后左侧侧边栏切换为该空间的 VS Code 风格资源管理器（`features/space-browser` 的 `SpaceExplorer`，目录按需经 `space_list_entries` 展开），主区域由 `SpaceFileViewer` 只读显示文本/代码（行号与语法高亮；前端先按 4000 行 / 单行 4000 字符 / 总 20 万字符预算裁剪再高亮与渲染，`space_read_file` 限 2 MiB），无法显示的文件显示文件类型图标与原因；点击笔记空间切换仓库。导航轨与设置页不再保留独立空间工作台入口。它不迁移既有仓库、不改变笔记索引与同步链路；Notebook 仍由 `config::repos` 持有，Sync Folder 只读浏览且不进入笔记 / Wiki 索引。

```mermaid
flowchart TB
    subgraph Frontend["前端 (React + TS Strict)"]
        subgraph View["View 层 (纯渲染, 零业务逻辑)"]
            Pages[pages/]
            Components[components/ + features/*/components]
        end
        subgraph Logic["逻辑层"]
            Hooks[hooks/ 编排]
            Stores[stores/ Zustand]
            Queries[queries/ TanStack Query]
        end
        subgraph Client["数据访问层"]
            IPC[api/ IPC Client<br/>类型安全封装]
        end
        View --> Logic --> Client
    end

    subgraph Backend["Rust Core (Tauri)"]
        Commands[commands/ Controller 层<br/>参数校验 + 错误映射]
        Services[services/ Service 层<br/>业务用例编排]
        Repos[repositories/ Repository 层<br/>Git 与文件系统抽象]
        Domain[domain/ 实体与错误类型<br/>零外部依赖]
        Commands --> Services --> Repos --> Domain
    end

    IPC <-- "Tauri IPC (serde)" --> Commands
    Repos <--> Git[(本地 Git 仓库<br/>工作目录)]
    Repos <--> Remote[(远端 Git 仓库<br/>GitHub / Gitee / 自建<br/>HTTPS + 平台凭证)]
```

## 3. 分层职责与防腐化规则

### Rust Core（后端）

- `commands/`（Controller）：一命令一文件。只做参数反序列化、调用 Service、把 `Result<T, AppError>` 返回给前端。**禁止出现业务逻辑**。
- `services/`（Service）：一个业务用例一个文件/模块。编排 Repository，实现 PRD 中的业务规则（如防抖提交策略）。
- `repositories/`：trait 与实现分离。`git_backend.rs` 定义 `GitBackend` trait，`git2_backend.rs`（本地操作）+ `git2_remote.rs`（网络操作，含历史重置后的 `force_push`）是 libgit2 实现；`repo_maintenance.rs` 定义 `RepoMaintenanceBackend` trait（完整性检查，避免继续膨胀 `GitBackend`），`git2_maintenance.rs` 为 libgit2 只读实现；`repo_rewrite.rs` 定义 `RepoRewriteBackend` trait（历史重置，全应用唯一会物理丢弃 Git 对象的能力），`git2_rewrite.rs` 为 libgit2 + 文件系统实现（旧 `.git` 先移出为同级备份，重建或推送失败即还原，成功后才删除）；`file_storage.rs` / `note_files.rs` / `file_tree.rs` 为文件系统访问（受 300 行上限拆分）。未来可换实现，Service 零感知。
- `domain/`：实体（`Note`）、值对象（含 `hosting.rs` 的托管平台元数据与 `remote.rs` 的远端凭证）、统一错误 `AppError`。**零外部依赖**，不 import git2 / tauri。

#### 仓库相对路径约定

仓库相对路径（笔记、资产、搜索结果、wiki / 收藏条目）在前端与 Markdown 里**统一用 `/` 分隔**。`Path::strip_prefix` 在 Windows 上产出 `\`，因此 Rust 侧所有对外出口（`note_service::to_meta`、`file_tree::rel_path`、`search_service`、`wiki_service`、`asset_files`、`note_files::unique_note_path` 等）都必须经 `domain/path.rs::to_slash` 归一；前端 `features/file-tree/utils/path.ts` 的 `getDirectoryPath` / `splitPath` / `normalizeFolderPath` 做同样兜底。这样同一文件在文件树、编辑器、收藏与 Git 错误信息里始终是同一个 id，标题重命名与移动的默认目录也不会退回仓库根。`.gitnote/favorites.json` 等历史清单在**读取时**迁移，读操作不写盘。

#### 托管平台抽象（多平台笔记仓库）

笔记仓库的远端平台是可扩展维度，当前支持 GitHub 与 Gitee：

- **平台单一事实来源**：`domain/hosting.rs` 的 `HostingProvider` 承载 API 基址、Token 获取页、展示名、是否支持应用内建仓与 **HTTPS 凭证用户名**（GitHub 用 `x-access-token`；Gitee 用账号名，未知时回退 OAuth 克隆约定 `oauth2`）。同一文件提供 `host_of` / `from_remote_url` / `provider_for_url` 三个纯函数负责从远端地址识别平台。
- **REST 适配**：`services/hosting/{mod,github,gitee}.rs` 按平台分发 `fetch_login` / `create_repo` / `list_repos`，共用 `hosting/http.rs` 的 agent 与错误映射（401/403 → AUTH_2001，网络 → AUTH_2002）。平台差异（如 Gitee 用 `Authorization: token`、GitHub 用 `Bearer`）只出现在各自适配文件内。GitHub 与 Gitee 均支持应用内建仓；Gitee 建仓响应没有固定 `clone_url`，按 `clone_url` → `html_url` → `full_name` 顺序推导 HTTPS 克隆地址。账号仓库列表同样分页读取（`per_page=100`，最多 10 页），解析为 `RemoteRepoDto` 并跳过缺少身份的异常条目；`Gitee` 列表复用同一克隆地址推导。
- **凭证按平台分槽**：`services/auth_store/{mod,desktop,mobile}.rs`。桌面对应 `auth.<平台>.token`（AES-256-GCM，共享密钥 `auth.key`，0600）；移动端对应钥匙串条目 `<平台>_token`。升级前的单一 `auth.token` 视为 GitHub 凭证，读取时回退、写入后清理。非敏感的账号名记在 `gitnote.json` 的 `providerLogins`。
- **凭证接缝**：Service 层组装 `RemoteCredential { username, token }` 交给 `GitBackend` 的五个远端方法（`clone_repo` / `ls_remote` / `fetch` / `pull` / `push`），Repository 层不再假设用户名。
- **未知 host 回退默认平台**：绑定自建 GitLab 等未被识别的托管时沿用 GitHub 凭证与 `x-access-token`，保持历史行为不回归；该行为是刻意的兼容策略。
- **缺凭证的可操作错误**：目标平台没有可用令牌时，Service 返回 `AppError::AuthLoginRequired { provider, display_name }`（仍映射为 `AUTH_2001`），`AppErrorDto.provider` 带上平台 id，`commands/repo/{bind,create,list_remote}.rs` 对认证类失败统一用 `with_auth_provider` 补齐平台。前端 `loginProviderOf` 据此在绑定/建仓表单里直接给出「登录 {平台} 后继续」，而不是只弹一句「未登录」把用户卡住。
- **添加新平台**：新增一个 `HostingProvider` 成员与元数据 → 新增一个 `services/hosting/<平台>.rs` 并在 `mod.rs` 注册 → 前端无需改动（平台列表由 `auth_status` 下发，平台 id 用字符串传递）。

### 前端

- `pages/`：页面级组件只做组装，< 50 行。
- `features/<domain>/`：按领域垂直切分（note / file-tree / sync / settings…），每个 feature 内含 `components/` `hooks/` `utils/` `types.ts`。**新增功能 = 新增 feature 目录，禁止向既有 feature 堆砌**。
- `components/`（atoms/molecules）：业务无关基础组件，不 import 任何 feature。
- `api/`：**前端唯一跨边界点**。组件永远 `import { noteApi } from '@/api'`，严禁在组件中直接 `invoke()`。
- `stores/` 与 `queries/` 职责见 `CODING_STANDARDS.md` 第 2 节。

### 依赖方向（强制）

```text
View → Hooks/Queries → api/ → IPC → commands → services → repositories → domain
```

- 禁止反向依赖；`domain/` 不依赖任何其他层。
- 前端 `components/`（通用组件）不得依赖 `features/`。
- 桌面壳与移动壳单向组装共享业务：桌面入口只在 `pages/workspace/`，移动壳固定在 `features/mobile-shell/`；禁止桌面壳 import 移动壳，反之亦然。共享领域组件和 Hook 不感知平台，平台差异必须收敛到 `src/platform/` 或 `src-tauri/src/platform/`。
- 改动归属必须显式判定为 `desktop`、`mobile` 或 `shared`；判定不了时按 `shared` 处理。共享改动必须保留桌面交互，并通过桌面与移动验证门禁。
- ESLint `no-restricted-imports` 机器强制上述边界。

## 4. 目录结构

```text
GitNote/
├── docs/
│   ├── PRD.md
│   ├── ARCHITECTURE.md
│   └── CODING_STANDARDS.md
├── src/                          # 前端 (React)
│   ├── main.tsx
│   ├── app/
│   │   ├── router.tsx            # 路由表 (唯一集中声明处，路由级 React.lazy 代码分割)
│   │   ├── ShellSwitcher.tsx     # 壳切换：按视口组装桌面/移动壳（双壳唯一交汇点）
│   │   ├── MobileWorkspaceContent.tsx  # 移动壳组装（侧栏/编辑器插槽注入）
│   │   └── providers.tsx         # QueryClient/Theme 等 Provider 组装
│   ├── i18n/                     # 翻译字典与 useTranslation（纯前端显示语言）
│   ├── pages/                    # 页面级组件, 只做组装
│   │   └── workspace/            # 桌面三栏壳：index.tsx + WorkspaceLayout / Sidebar / NavRail / Columns + useSidebarResizer / useWorkspaceActions
│   ├── features/                 # 按领域垂直切分 (核心防腐化手段)
│   │   ├── note/
│   │   ├── richtext/            # 真富文本编辑器（TipTap），读写 `.gitnote` JSON
│   │   │   ├── components/       # 每个组件 < 220 行
│   │   │   ├── hooks/            # 状态/副作用/IPC 编排全部在此
│   │   │   ├── utils/            # 纯函数
│   │   │   └── types.ts
│   │   ├── file-tree/           # 目录树 + 顶部仓库标识/切换器（多仓库时定位当前库）
│   │   ├── space-browser/       # 多空间侧栏：同步文件夹资源管理器（VS Code 风格树）与只读文件查看器
│   │   ├── sync/
│   │   ├── search/              # 全文搜索 + Cmd+K 命令面板
│   │   ├── asset/               # 图片/附件导入 + 光标插入引用
│   │   ├── capture/             # 快速捕捉：全局事件入口 + 捕获框 + 快捷键设置 + Android 分享确认
│   │   ├── wiki/                # 标签系统 + 双链 2.0（标题/别名解析、别名编辑、标签治理/筛选、未链接提及转换、重命名引用改写、链接健康诊断）
│   │   ├── ai/                  # AI 写作动作 + 问答面板 + 结构化引用芯片（P0-AI-1 ~ P0-AI-5）
│   │   ├── mcp/                  # MCP 设置页 + 写入后 UI 刷新桥（仅桌面端展示入口）
│   │   ├── export/              # 导出 PDF：打印预览 overlay + TipTap JSON → HTML
│   │   ├── auth/                 # 登录（Token 校验/保存）
│   │   ├── repo/                 # 绑定/创建仓库
│   │   ├── commit/               # 手动提交面板 + 提交信息生成（`chore: …`）
│   │   ├── discard/              # 按文件丢弃本地改动（多选/全选回滚到上次提交）
│   │   ├── favorites/            # 收藏面板
│   │   ├── git-graph/            # 全仓提交图（含按提交恢复文件）
│   │   ├── recent/               # 最近打开面板
│   │   ├── settings/             # 设置页（左分类导航 + 右内容区，取代设置弹窗）
│   │   ├── mobile-shell/          # 移动端壳：单栏导航、编辑器路由栈、触控样式
│   │   ├── update/                # 桌面与移动端更新（检查 / 下载 / 安装 / 发布说明）
│   │   ├── diagnostics/           # Markdown 诊断（未闭合围栏 / 表格结构 / 图片断链）
│   │   ├── close-guard/           # 退出确认（未落盘草稿 + 未提交变更）
│   │   └── support/               # 错误边界（渲染崩溃可恢复）
│   ├── components/               # 业务无关组件
│   │   ├── atoms/
│   │   └── molecules/
│   ├── api/                      # IPC Client, 一领域一文件
│   │   ├── client.ts             # invoke 薄封装 + 错误统一转换
│   │   ├── types.ts              # 与 Rust DTO 结构一致的镜像类型
│   │   ├── error.ts              # AppErrorDto 反序列化与错误码类型
│   │   ├── index.ts              # 统一导出
│   │   ├── note.api.ts / repo.api.ts / sync.api.ts / auth.api.ts / asset.api.ts / wiki.api.ts / search.api.ts / history.api.ts / ai.api.ts / capture.api.ts / favorite.api.ts / update.api.ts / release.api.ts / mobile-update.api.ts / app.api.ts / back-button.api.ts / close-guard.api.ts
│   ├── stores/                   # Zustand, 按领域切片（session / ui / command-palette …）
│   ├── queries/                  # TanStack Query hooks (服务端/Git 状态)
│   ├── hooks/                    # 跨领域通用 hooks（useNetworkStatus 等）
│   ├── platform/                 # 平台差异收敛点（运行时判定 / 返回手势 / 软键盘 inset / 外链 / 原生日期控件 / CSP nonce）
│   ├── utils/                    # 纯工具函数, 无 React 依赖
│   └── styles/
│       └── tokens.css            # 设计 Token (明暗双主题)
├── src-tauri/                    # Rust Core
│   ├── src/
│   │   ├── main.rs               # 仅做 Command 注册, < 50 行
│   │   ├── commands/             # Controller: 一命令一文件
│   │   │   ├── mod.rs            # 仅 re-export
│   │   │   ├── asset/            # exists.rs / import.rs / import_bytes.rs
│   │   │   ├── note/             # create.rs / create_folder.rs / import.rs / import_document.rs / read.rs / update.rs / batch_update.rs / delete.rs / delete_folder.rs / move.rs / convert.rs / tree.rs / list.rs / search.rs / wiki.rs / wiki_refactor.rs / favorites_list.rs / toggle_favorite.rs
│   │   │   ├── git/              # commit.rs / pull.rs / push.rs / status.rs / status_files.rs / sync.rs / resolve.rs / resolve_file.rs / conflicts.rs / conflicts_export.rs / graph.rs / diff.rs / restore.rs / discard.rs
│   │   │   ├── repo/             # bind.rs / create.rs / list.rs / rename.rs / remove.rs / switch.rs / validate.rs / path.rs / backup.rs / restore.rs / integrity.rs / size.rs / reset_history.rs
│   │   │   ├── auth/             # save_token.rs / validate.rs / status.rs / logout.rs
│   │   │   ├── ai/               # config.rs（get/save）/ models.rs / generate.rs / generate_stream.rs / chat.rs / chat_stream.rs
│   │   │   ├── mcp/              # status.rs / set_enabled.rs / set_port.rs / rotate_token.rs（桌面端 MCP 生命周期）
│   │   │   ├── capture/          # create.rs（写 inbox/）/ settings.rs（快捷键读写与注册状态）/ share.rs（Android intake 读取与 ack）
│   │   │   ├── task/             # board.rs / create.rs / update.rs / toggle.rs / delete.rs
│   │   │   └── 顶层单文件：# app.rs / close_guard.rs（退出确认与草稿上报）/ print.rs（系统打印）/ save_file.rs（保存对话框）/ update.rs + update/state.rs（移动端更新下载 / 精确取消 / 下载槽位）/ update_desktop.rs + update_desktop/flow.rs（桌面端断点续传下载、验签与安装）/ blocking.rs（阻塞任务桥）
│   │   ├── services/             # 一用例一模块（含 note / note_content / note_batch_service（批量更新与回滚）/ note_favorite / search / wiki / wiki_frontmatter（统一 YAML frontmatter）/ wiki_parser / wiki_refactor_service（重命名/移动重写双链）/ wiki_mention_*（提及扫描、掩码、替换）/ capture_service / capture_content（文件名、标题、Markdown 组合纯函数）/ ai / ai_context（结构化检索）/ asset / task / history / history_reset / sync / retry（退避纯函数）/ discard / repo / backup / restore / maintenance / conflict_export / update（update_service 移动端 APK 下载与校验 / update_apk_transport 移动端单次请求与流式写盘 / update_transfer 断点续传决策与进度节流 / update_part 分片互斥写入 / update_desktop 桌面端流式续传） / ai_store / secure_store / auth_service + auth_store（按平台分槽） / hosting（平台 REST 适配）/ repo_lock（仓库写互斥）/ draft_state（未落盘草稿）/ mcp（协议、工具、HTTP、Token、客户端配置写入））
│   │   ├── repositories/         # trait + 实现分离（git_backend（trait）/ git2_backend / git2_remote / git2_history / git2_graph / git2_discard / git2_rewrite / git2_maintenance / git2_error + repo_maintenance / repo_rewrite（trait） / file_storage / note_files / file_tree / asset_files / task_files / favorite_files / backup_files / restore_files / repo_size / ca_bundle / llm + llm_stream）
│   │   ├── domain/               # 实体、值对象、AppError（含 note / search / history / history_reset / asset / wiki / capture（CaptureSettingsDto / CaptureInputDto / SharedCaptureDto）/ task / favorite / commit / discard / sync / remote / hosting / rich_text / ai / ai_settings / mcp / backup / maintenance / update / dto）
│   │   ├── config/            # mod.rs（持久化）+ repos.rs（仓库注册表纯逻辑）+ redact.rs（错误文本脱敏）
│   │   └── platform/          # 平台差异收敛点：android_bridge.rs / android_jni.rs（JNI 桥）+ capture_shortcut.rs（桌面全局快捷键注册/替换/状态）+ tray.rs（桌面托盘与窗口生命周期）+ fallback.rs（非 Android 桩）
│   └── Cargo.toml
├── src/e2e/                     # 浏览器内 IPC mock（命令策略表 + 安装器 + note/wiki/ai/capture 夹具）
├── e2e/                         # Playwright spec（桌面与 390px 移动布局）
├── src-tauri/gen/android/app/src/main/java/dev/gitnote/app/
│   ├── MainActivity.kt          # ACTION_SEND 冷启动与 onNewIntent 入口
│   └── ShareIntake.kt           # 文本/图片原子写入 app cache（图片 ≤ 20MB）
├── package.json / tsconfig.json (strict: true)
└── 根级配置 (eslint / prettier / tailwind)
```

## 5. 关键运行时设计

- **设置页**：`features/settings` 提供全屏设置视图（参考 Obsidian / VS Code 的设置布局）——左侧分类导航轨道（通用 / 账户与仓库 / 外观 / AI / MCP（桌面）/ 更新）+ 右侧滚动内容区，取代早期把所有设置堆在一个弹窗里的做法。原「仓库」与「账户」两个分类已合并为「账户与仓库」（id 仍为 `repositories`，组件 `AccountRepoManager` 内部分「账户」「仓库」两个区块），`settings.sectionRepositories` / `settings.account` 文案保留作区块标题。分类注册表 `settingsSections.tsx` 同时驱动导航与内容渲染（策略表）；激活分类存于 `ui.store.settingsTab`，`openSettings(tab?)` 支持从 AI 面板等入口直达指定分类。设置视图以全屏覆盖层挂在工作区布局内，不破坏工作区会话（编辑器状态保留）。「账户与仓库」的仓库区（`RepoManager`）以表格展示已绑定仓库（仓库 / 占用 / 操作三列）：`RepoRow` 在占用列按仓库 id 懒加载 `get_repo_size`，操作列提供设为当前、检查（刷新占用并打开 `RepoIntegrityDialog` 调用 `check_repo_integrity`）、重置历史（`ResetHistoryDialog` 调用 `reset_repo_history`）、重命名、移除；三个仓库命令均接受可选 `repoId`（缺省为当前活动仓库），由 `config::repos::resolve_repo` 解析目标仓库。「仓库」标题右侧新增「+」（`RemoteRepoPickerDialog` + `useRemoteRepoPicker`）：`list_remote_repos` 读取已登录平台账号下的仓库并按归一化远端地址标记已绑定；多选后逐个调用 `bind_repo(activate=false)` 克隆注册，不抢占当前活动仓库（原无仓库时首个自动激活），部分失败保留失败项可重试。账户区只保留按平台登录 / 断开，已移除整页「退出登录」按钮。设置 → 通用新增「自动化」区块（`AutomationSettings`）：自动同步间隔（关闭 / 5 / 15 / 30 / 60 分钟）与自动重置历史间隔（关闭 / 1 / 7 / 30 天）存于 `stores/auto-maintenance.store.ts`（localStorage，默认关闭，非法值回退关闭），`useAutoMaintenance(repoPath)` 在 `WorkspacePage` 挂载（桌面与移动共用）：到点分别复用一键同步（`useSyncNowMutation`）与历史重置（`useRepoResetHistory`，共用后端前置校验与写锁，失败静默跳过本次）；超过 32 位 `setTimeout` 上限的长间隔按 `scheduleRecurring` 分段。

- **保存、提交与推送**：编辑器变更 → 前端最长 3s 后落盘（`useNoteSaveQueue` 计时从首次变更起算：连续输入期间同样会落盘，不因继续输入而无限推迟；自动保存只写盘，**不是**提交）；工具栏不提供常驻保存按钮，Cmd/Ctrl+S 可立即 flush，保存失败保留 dirty 并提供重试。**不再有任何自动 commit**：版本化由用户手动触发——工作区「提交版本」入口（桌面经命令面板「保存版本」；移动端头部在有待提交变更时显示）打开提交面板，列出待提交变更（增/改/删 + 路径）并自动生成可编辑的 message（`chore: <YYYY-MM-DD HH:mm> · 更新 N 个文件` + body 文件列表；前后端各有一份口径一致的纯函数 `domain/commit.rs` / `features/commit/utils/message.ts`）。一键同步执行「同步前兜底提交 → Pull → Push」：存在未提交变更时按同一规则生成 message 再提交；冲突解决提交固定为 `note: resolve conflict`。启动与联网恢复只调用 `git_pull`，不提交、不推送本地改动；独立拉取在本地有未提交修改时优先安全快进并保留不冲突内容，分叉合并则要求先保存版本或撤销。新建、导入、类型转换与历史恢复都只写工作区，不生成提交；资产导入与收藏/取消收藏是仅有的例外，各自保留一次即时提交（`note: asset <path>` / `note: favorite <path>` / `note: unfavorite <path>`）。策略细节由 Service 层实现，Controller 不感知。
- **关闭即最小化到托盘 + 退出前确认（桌面）**：关闭按钮不再销毁窗口——`platform/tray.rs` 在 `WindowEvent::CloseRequested` 里 `prevent_close()` + `hide()`，把窗口收进托盘（托盘图标与「显示主窗口 / 退出 GitNote」菜单在 `setup` 创建，状态存在 `TrayState`；托盘不可用时关闭按钮退回「待保存变更确认后关闭窗口退出」，避免窗口隐藏后无法恢复）。真正退出（托盘菜单 → `app.exit(0)`）统一走事件循环的 `RunEvent::ExitRequested`：存在待保存变更时 `prevent_exit()` + `app.emit("app:close-requested")` 并先把窗口从托盘叫回前台，由前端弹确认框，`confirm_close` 放行后才退出；更新安装的进程重启（`RESTART_EXIT_CODE`）不做确认，直接放行。判定条件同时覆盖「Git 工作区未提交」与「编辑器有未落盘草稿」——草稿还没写进工作区、`git status` 看不到，因此由 `features/note/utils/draftRegistry.ts` 登记各编辑器实例，dirty 状态变化经 `set_draft_dirty` 上报 `commands/close_guard.rs` 的 `DraftState`；确认退出时 `useCloseGuard` 先 `flushPendingDrafts()`（失败则留在应用内并提示），再调用 `confirm_close`。移动端没有窗口关闭事件与托盘，不受此机制影响。托盘菜单文案是原生 UI，暂不跟随应用内语言切换。
- **离线优先**：所有读写只操作本地仓库；Push/Pull 失败进入待同步状态，网络恢复事件触发重试（前端 `online` 事件 + Query 重取）。
- **同步自动重试边界**：只有幂等操作自动重试。退避策略在 `services/retry.rs`（指数 + 抖动 + 上限，纯函数，等待/进度/取消可注入），当前只包在拉取阶段 `sync_service::pull_stage` 上，且仅对 `AppError::SyncNetwork` 生效；`push` 非幂等，任何情况下都不自动重试，拉取未成功也不会推送。重试进度经 Tauri Channel 下发，前端收敛在 `useSyncRetryStore`（手动 / 启动 / 命令面板共用），`cancel_sync_retry` 只结束退避等待、不中断已发出的请求。前端不得对 `sync_now` 整体做重试（会重放 push）。
- **同步失败定位**：`sync()` 返回 `Result<SyncStatus, SyncFailure>`（`services/sync_service.rs`），在 commit / pull / push 三段各自归因，把 `SyncStage`、可定位文件（拉取冲突路径、未完成合并的冲突文件）与建议码 `hint` 一并交给命令层；`sync_now` 因此不走会抹平错误上下文的 `commands::blocking`，改用 `spawn_blocking` 后经 `sync_failure_dto(...)` 映射为 `AppErrorDto`（`stage` / `files` / `hint` 均为可选，非同步错误不序列化）。前端 `deriveSyncFailure` 优先采用后端 `stage` / `hint`，缺失时才按错误码推断，保证旧数据与本地错误仍有可读阶段；失败文件为仓库相对路径，桌面与移动共用同一 `shared` 横幅（>5 条折叠为计数）。
- **冲突处理（P1-3，`features/sync`）**：`useConflictMerge` 是唯一编排点，桌面与移动只是同一份状态的两种排布——桌面 `DesktopConflictPanes` 三栏并排，移动 `MobileConflictPanes` 分页签单栏 + 底部操作条（`ConflictPanes` 复用行级挑选 / 合并编辑器 / 操作条）；`useIsMobileViewport` 与 `mobile-shell/styles.css` 的 `@media (max-width: 767px)` 用同一断点，避免出现「壳换了但面板没换」。单文件「保留本地 / 保留远端」直接 `resolve_file_conflict` 写回该侧原文，`全部保留 / 全部使用远端` 走 `resolve_conflict`，两者都复用同步失败的展示口径（`ConflictFailureBanner` + `deriveSyncFailure`）回显原因与重试，失败不再静默。冲突清空后的自动 Push 只触发一次（ref 守卫）：push 失败时的 mutation 状态变化会重跑 effect，自动重连式重试会变成失败循环，收尾改由用户点重试；`conflicts` 查询在批量解决后一并失效，避免面板残留已解决的文件。仓库仍在合并态但冲突列表已空时，面板给出「完成合并并推送」出口，用户不必回工作区兜圈。
- **移动端更新（平台专属）**：Android 走公开分发仓库 APK 分发，不接 updater 插件（`capabilities/mobile.json` 只有 `core:default`，`plugin-process` 也只在非移动 target 依赖中）。链路：`releaseApi.fetchLatestRelease`（`src/api/release.api.ts`）并发请求 GitHub 与 Gitee 公开分发仓库并采用最先成功返回的镜像（中止较慢请求；显式更新源时只请求该镜像），解析 `assets[]` 中的 APK 与 `.sha256` 下载地址，Gitee 走发行版接口及附件列表（`releases/{id}/attach_files`），再进入弹窗/设置页点「立即更新」→ `useMobileUpdate` 调 Rust `download_update`（`commands/update.rs` + `services/update_service.rs`，ureq 分块下载到 `app_cache_dir/updates/`（DNS 与连接 15s / 请求发送与响应头 30s / 响应体空闲 60s；不设 recv_response 与全局超时，避免 ureq 到期后把响应体读取等待压到 1 秒导致慢网误超时；`Accept-Encoding: identity` 防止透明 gzip 破坏 Range 偏移；正式运行 `https_only`），Channel 回传进度，可取消）；主镜像下载失败时以另一镜像重新查询同版本并重试一次（版本不一致或缺少资产则不切换）→ SHA-256 校验（校验和随 Release 上传，下载地址白名单限定公开分发仓库 `wzy-777/GitNote-Releases` / `Zhiyuan_WZY/GitNote-Releases` 的附件地址）→ `install_update` 经 `src-tauri/src/platform/` 的 JNI 桥调 Kotlin `ApkInstaller`（FileProvider + 系统安装 Intent；缺「安装未知应用」权限时先跳系统授权页）。下载支持断点续传：未完成分片稳定命名为 `gitnote-<version>.apk.part`（`services/update_transfer.rs` 负责先按 WHATWG URL 规范化地址再校验公开分发仓库前缀（拒绝 `..`、`%2e/%2f/%5c`、反斜杠、userinfo、显式端口与 `//`，请求只使用规范化后的地址）、Content-Range 解析与续传决策：206 起点匹配才追加、200 忽略 Range 则截断重写、416 且分片等于远端总大小则直接进入校验、416 对不上或 206 错位则删除分片重新发起完整请求，绝不把 416 响应体当安装包写入；Gitee 附件 CDN 目前忽略 Range 返回 200，因此固定 Gitee 时中途失败会退化为整包重下，回退到 GitHub 时仍可复用已落盘分片续传）；`services/update_part.rs` 的 `PartWriter` 在共享锁内完成打开 / 写入 / 删除 / 重命名，且写入、删除、重命名前都在锁内确认本任务未被取消（取消后的旧任务不得再改动共享分片）；取消、网络失败均保留分片，按「本次尝试实际写入新字节」判断进展并自动以 Range 续传（同一地址最多 3 次；服务端 200 忽略 Range 重启后即使分片比原来短仍算有进展；无进展立即把错误交给镜像回退），校验和不匹配时删除分片并从头重下一次；跨镜像回退与重启后同样复用该分片继续续传。取消是异步的：前端点「取消下载」即回「有新版本」，不把界面挂在「下载中」等后端返回（`useMobileUpdate` 按下载代际丢弃迟到结果，查询备用镜像期间取消也不会再发起备用下载，迟到进度事件也不会覆盖新任务）；下载命令与取消命令都携带前端生成的 `requestId`（下载代际），`UpdateDownloadState` 只取消匹配 `requestId` 的当前任务，避免迟到的旧取消误伤刚重入的新任务（无 id 时取消当前任务，兼容桌面端）；取消先于异步下载命令进入槽位时记入有界待取消队列，任务 `acquire` 时直接以已取消状态启动且不触碰任何文件；后端在发请求前、响应后、取校验和 / 算摘要前逐点确认取消，`UpdateDownloadState::acquire` 放行已被取消的旧任务，旧任务在分片锁内确认取消后不会再写 / 删 / 重命名共享分片，因此取消后可以立刻重下续传，旧任务卡在阻塞调用里也不会占着槽位。安装确认由系统弹窗完成，应用不代办；Release 缺 APK 资产时降级为浏览器跳转。版本比较是 `features/update/utils/version.ts` 纯函数（严格大于、无法解析即 false）；检查/下载/安装状态收敛在 `useMobileUpdateStore`，弹窗与设置页共用；更新源偏好存于 `stores/update-source.store.ts`（localStorage，`auto | github | gitee`，默认 `auto`）；请求失败静默降级。「忽略此版本」按版本号持久化到本机 localStorage。WebView 的 CSP `connect-src` 同时放行 `https://api.github.com` 与 `https://gitee.com`，否则前端 Gitee 回退请求会被拦截。Android 上 `open_external` 也走同一 Kotlin 桥（opener crate 无 Android 实现）。
- **凭证流**：Token/API Key 通过 `SecureStore` 按平台分流写入——移动端走系统钥匙串（iOS Keychain / Android Keystore，`keyring` 插件），桌面端为 AES-256-GCM 加密文件落盘到 app_config_dir（密钥 `auth.key` 与密文 `auth.<平台>.token` 同目录，文件权限 0600；升级前的单一 `auth.token` 按 GitHub 凭证兼容读取）；Rust 层按需读取，前端永远拿不到明文。威胁模型：桌面端任何能读取用户配置目录的本地进程即可同时拿到密钥与密文完成解密，机密性完全依赖 OS 级目录权限（0600）缓解；对凭证保护有更高要求的场景应使用移动端钥匙串路径。
- **多仓库注册表**：config 维护 `repos` 列表与 `active_repo_id`；活动仓库即各 note/git Command 通过 `config::require_repo_path` 解析的当前仓库，切换活动仓库后工作区以 `workspaceEpoch` 触发整页重挂载加载新仓库。移除活动仓库后自动切换剩余仓库；旧版单仓库 `repoPath` 配置在加载时自动迁移。
- **登录态**：`has_token` 这类非敏感状态存于 app config，路由守卫不直接解密 token。
- **Repo Git Graph（版本历史 / Diff / 回滚）**：`features/git-graph` 提供全仓提交面板，桌面端由命令面板「Git 历史」打开（移动端不提供入口）。`git_repo_history` 拉取全仓提交（含每 commit 直接改动的文件），`git_file_diff` 计算选中提交相对其父提交的单文件 diff（行级 +/-），`git_restore_file` 把文件恢复到指定提交并写回工作区，随后前端刷新列表/树/同步状态并让编辑器重载（不生成提交，版本化交给用户手动提交或同步前兜底）。单篇笔记级的独立历史面板已移除。全仓提交遍历位于 `repositories/git2_graph.rs`，diff / 恢复位于 `repositories/git2_history.rs`（libgit2），Service 仅依赖 `GitBackend` trait。
- **提交面板改动预览（P1-24）**：`git_working_diff` → `services/working_diff_service.rs`（路径校验允许 `.gitnote/` 等隐藏路径、拒绝大小写不敏感的 `.git` 与 `..` 穿越）→ `repositories/git2_working.rs`（canonicalize 兜底拒绝 Git 目录内路径；`HEAD` 树 → 工作区，覆盖已暂存 / 未暂存 / 未跟踪；二进制与超过 2 MiB 的文件按二进制处理，单次最多 4000 行 / 512 KiB、单行最多 2000 字符并标记截断；符号链接只返回目标）。前端 `features/commit` 用 `useWorkingDiffQuery` 按选中文件查询，`CommitFileList` + `CommitDiffPane` 在桌面为双栏、移动端为上下排列；全程只读，不写工作区、不产生提交。
- **丢弃本地改动（P1-19）**：`features/discard` 提供面板（移动端头部入口；桌面已移除常驻「版本」入口，待提交变更多选 / 全选 + 二次确认勾选），`syncApi.discard` → `git_discard_changes`（走 `RepoWriteGuard`，与同步 / 提交互斥）。`services/discard_service.rs` 负责路径校验（允许 `.gitnote/` 等隐藏路径、拒绝 `.git` 与穿越）、合并态拒绝（`SYNC_4006`）与 `changed_files` 复核（只处理确实仍是变更的路径，其余记入 `skipped`）；`repositories/git2_discard.rs` 对每个路径执行「`HEAD` 中存在 → 写回该 blob 并 `index.add_path`，否则删除工作区文件并 `index.remove_path`」，逐个处理、单个失败即中断并回报已处理数量。前端在丢弃前 `flushPendingDrafts`，成功后失效整个工作区读取面并经 `note-reload.store` 的 forced 通道让编辑器以磁盘内容为准（当前笔记被删除时回到列表）。
- **全文搜索与命令面板**：全文搜索入口位于侧边栏目录工具栏；`features/search` 同时提供 Cmd+K 命令面板，输入经 150ms 防抖后调用 `search_notes`（Rust 侧 `spawn_blocking` 扫描仓库 Markdown 与 `.gitnote` 文件，忽略大小写匹配标题 + 正文，标题命中优先，最多 30 条，返回行号与上下文片段）。后端支持 `tag:xxx` 语法与 `kind` / `directory` / `tags` 结构化过滤，先过滤再截断；`SearchResult` 返回 `tags` 供前端 facet 与过滤；搜索不把 Markdown frontmatter 当正文命中，行号按剥离 frontmatter 后的正文偏移校正。前端 `SearchFilterBar` 提供类型 / 目录 / 标签筛选，`utils/filters.ts` 做本地兜底与高亮；命令面板注册「打开标签索引」与各标签快速打开命令。面板开关/查询/选择为全局 UI 态，存于 `stores/command-palette.store.ts`（Zustand）；搜索结果走 TanStack Query 缓存。
- **Markdown 标题**：展示标题与正文标题解耦——优先读取 frontmatter `title`（显式元数据），否则回退文件名 stem；正文 H1 只用于内容渲染、大纲和全文搜索，不再自动覆盖展示标题。domain 纯函数不引入 YAML 解析依赖，支持常见单行 `title` 标量。
- **图片/附件管理**：`features/asset` 提供资产导入编排——文件拖放到编辑器或工具栏图片按钮选择文件，前端经 `import_asset`（源路径）/ `import_asset_bytes`（字节）写入仓库 `assets/`（重名自动追加 `-1`，单文件 ≤ 20MB），随后以 `![文件名](assets/xxx.png)` 仓库相对路径在光标处插入引用（跨设备可移植），并以 `note: asset <path>` 立即提交版本化。预览层 `MarkdownPreview` 把仓库相对图片路径解析为本地绝对路径后经 `convertFileSrc` 渲染，外部 URL 保持原样。
- **永久删除**：删除笔记/目录为永久删除（不提供回收站）。删除经 `note_files::delete_note` / `delete_folder` 校验路径后直接 `remove_file` / `remove_dir_all`；前端删除确认框提示不可恢复，已提交内容仍可通过 Git 历史找回。目录 / 最近 / 收藏 / 标签入口由工作区导航轨内容区切换（切到最近 / 收藏 / 标签时退出同步文件夹浏览）；目录树根显示当前仓库名，树下方直接列出笔记空间与同步文件夹；点击同步文件夹后左侧显示该空间的资源管理器文件树、主区域只读显示所选文件（无法显示的文件显示类型图标），可通过文件树标题行的退出按钮返回编辑器；设置入口放在桌面导航轨底部。
- **标签与双链**：`features/wiki` 提供标签系统与 `[[wiki-link]]`。标签权威来源按笔记类型分流：Markdown 写 frontmatter `tags`（无该字段的历史笔记回退正文 `#tag`，先屏蔽 frontmatter / 代码 / URL / 链接并按 Unicode 边界），富文本只认 tag mark；Rust `services/wiki_frontmatter.rs` 用 `serde_yaml` 一次解析顶层 `title` / `aliases` / `tags`（非法 YAML 视为缺失 `tags`），供 `wiki_parser` / `wiki_service` / `search_service` / `note_service`（新建模板）复用。`wiki_index` 一次全仓扫描返回每篇笔记的标题 / 别名 / 标签 / 标题列表 / `[[双链]]` 与逐行上下文，前端纯函数聚合标签云、反链与出链目标（标题 → 别名 → 文件名，忽略大小写）。Markdown 预览经 `features/note/utils/remarkWikiLinks.ts` 把正文 `[[...]]` 转为 `wiki:` 链接（跳过行内代码、围栏代码块、frontmatter、公式、已有链接 / 图片与 `![[嵌入]]`），点击拦截跳转；编辑页工具栏「标签」窗口是添加 / 移除当前笔记标签的唯一入口（Markdown 经 `tagContent.writeMarkdownTags` 用 YAML Document 写 frontmatter 并保留注释 / 其他字段，富文本写 tag mark；非法 YAML 不静默覆盖并报错；正文手打 `#tag`、快速捕捉、导入与 `#` 补全均不产生标签，仅无 `tags` 字段的历史 Markdown 兼容回退正文 `#tag`），「双链与标签」面板只读展示标签 / 别名 / 出链 / 反链 / 未链接提及 / 链接健康诊断。侧边栏标签索引支持搜索、计数排序、最近更新排序、加载 / 错误 / 重试态、展开定位、多标签筛选（全部满足 / 任一满足 / 未标记，`utils/tagFilter.ts` 纯函数），并通过 `TagManagerDialog` + `useTagManager` + `utils/tagOps.ts` 做全局标签重命名 / 合并 / 删除（读取受影响笔记、展示数量确认、单次 `batch_update_notes` 写回与失败回滚）。
- **编辑器补全与双链面板**：CodeMirror 自动补全从 `useWikiIndexQuery` 的缓存索引读取笔记标题与标题级补全；纯函数仅识别光标所在行的未闭合 `[[...`，不再提供 `#` 标签补全（标签统一由编辑页工具栏「标签」窗口添加），补全不直接调用 IPC。预览复用同一索引区分已解析 / 未解析双链，wiki 索引同时提供去重逐行上下文供反向链接展示。`WikiPanel` 面板跳转后关闭，出链按 target + heading 去重保留，反链上下文可点击定位；索引 / 提及支持加载 / 错误 / 重试态，未链接提及支持筛选与截断提示。`utils/diagnostics.ts` 的 `diagnoseWiki` 只读聚合未解析双链、重复标题与孤立笔记，`WikiDiagnosticsSection` 展开显示并支持跳转。Markdown 未链接提及由 `services/wiki_mention_mask.rs` 统一掩码（跳过 frontmatter、围栏 / 缩进 / 行内代码、URL、Markdown 链接与已有双链；富文本跳过 code / link / tag / wikiLink mark），`UnlinkedMentionsResult { items, truncated }` 每篇来源最多 100 条；富文本转换写 `wikiLink` mark，`extensions/markSync.ts` 在文本编辑后同步 `tag` / `wikiLink` mark 属性。
- **Markdown 软渲染（WYSIWYG）**：`features/note/softRender/` 基于现有 `@lezer/markdown` 语法树实现 Typora 式软渲染——`utils/frontmatter.ts` 检测前置 frontmatter 并生成 `title` / `tags` / `aliases` 摘要，`widgets/frontmatter.ts` 的 `FrontmatterWidget` 折叠展示、光标进入区间展开源码；`utils/plan.ts`（纯函数）把语法树 + 光标/选区位置翻译成「渲染计划」（隐藏/淡显标记、行内样式、widget 与块级样式），`utils/ranges.ts` 用有序区间索引 + 二分查询保护区，避免大文档线性扫描（O(n²)）；`utils/blocks.ts` 处理标题（ATX 与 Setext）/围栏代码/引用/Callout/列表/分割线/表格，`utils/inline.ts` 处理加粗/斜体/删除线/行内代码/链接/图片/任务勾选，`utils/table.ts` 解析表格源码。`plugin.ts` 用 `StateField` + `EditorView.decorations.from` 产出 decoration（块级 decoration 必须走 state 层），widget 实现勾选框切换、图片渲染、表格与分割线；链接/双链信息编码进 mark 的 `data-*` 属性，点击经 `domEventHandlers` 打开外部 URL 或触发 `onOpenWiki`。源码 100% 原样保存，Git/搜索/wiki 索引不受影响；行内样式（加粗/斜体/删除线/行内代码）标记始终隐藏、编辑时保持渲染效果，标题/链接/图片/表格等结构元素在光标或选区命中时淡显原始标记以便就地编辑；围栏代码块编辑态隐藏 ```（围栏行只留行高充当块内边距），仅当光标落在围栏行或选区跨过围栏时才淡显（切语言/改围栏），点击已渲染的代码块/表格/图片等 widget 会自动把光标移入其源码区间（代码块直接落到正文首行，代码块顶栏/底栏空白与卡片右侧空白同样进入编辑，避免在块边界画出整块高的光标），任务项支持点击或空格键切换勾选。鼠标单击按命中行夹紧落点；普通软渲染行双击（含更快的连击）选中当前源码行且不含行尾换行，避免换行的 DOM 落在下一行行首把高亮带过去。代码块内双击交还原生单词选择，不用整行选区；CodeMirror 选区层裁到阅读列，代码文本再用装饰补可见高亮，避免长代码选区画到卡片右侧。编辑器通过 `useEditorExtensions` 注入 `softRender()`；**分栏视图下编辑侧固定为源码编辑**，软渲染仅用于单栏编辑视图；移动端窄屏单栏提供独立「源码」模式（全宽源码编辑替代分栏），此时关闭软渲染。
- **笔记类型与富文本**：笔记文件按扩展名区分类型——`.md`（Markdown）与 `.gitnote`（TipTap JSON），`domain/note.rs` 的 `NoteKind` 是权威判定（前端 `features/note/utils/noteKind.ts` 镜像一致）。新建入口先选类型再选模板，路径按类型补扩展名；`NoteEditor` 按 `kind` 路由到 CodeMirror（Markdown）或 `features/richtext` 的 TipTap 编辑器（富文本），富文本草稿即 TipTap JSON 字符串，复用同一套 3s 防抖自动保存。索引走双管道：`domain/rich_text.rs` 把 TipTap JSON 提取为纯文本/标题，`search_service` 与 `wiki_service` 据此让富文本笔记进入全文搜索、tag mark 与 `[[双链]]` 索引；`file_storage` / `file_tree` 均按 `NoteKind` 收集两类文件。
- **富文本编辑能力**：`features/richtext/extensions/` 承载富文本专用扩展——`image.ts`（`GitnoteImage`）把图片 `src` 存仓库相对路径、渲染时经 `resolveLocalAssetPath` + `assetUrl` 解析为本地可访问 URL（跨设备可移植，与 Markdown 资产一致）；表格用 `@tiptap/extension-table`（3×3 插入、列宽拖拽、删除表格，工具栏随选区显示）；`wikiLink.ts` 实现 `[[双链]]` mark——文本保留方括号原文（保证 Rust 索引提取），输入完整 `]]` 时经输入规则加 mark，渲染为可点击链接（`data-wiki-target` 委托跳转，复用 `useEditorWiki` 打开笔记），未链接提及转换写同一 mark；`markSync.ts` 在文本节点编辑后同步 `tag` / `wikiLink` mark 的 `attrs`（文本非法则摘除 mark）；`tag.ts`（`TagMark`）保留标签 mark 的渲染与序列化（`.tag-mark` 且保留 `#原文`），但不注册键入输入规则、也不从 Markdown 正文解析标签——标签只能由编辑页工具栏「标签」窗口或 Markdown frontmatter 转换写入；`slashCommand.ts` 用 `@tiptap/suggestion` + tippy 挂载 `SlashCommandList` 浮层实现 `/` 斜杠命令（标题/列表/任务/引用/代码块/表格/分割线/行内格式）；任务列表用 `@tiptap/extension-task-list` + `task-item`；`RichTextBubbleMenu` 提供选中文本的块级/行级气泡操作；`RichTextToolbar` 增加任务列表、导出/粘贴 Markdown 与一键转换按钮；Markdown 互转经 `tiptap-markdown`（`storage.markdown.getMarkdown()` 导出到剪贴板、`setContent` 粘贴导入）。`RichTextEditor` 点击委托同时处理 `data-wiki-target`（双链跳转）与 `data-tag`（标签）：优先调用壳层传入的平台中立 `onOpenTag` 回调（移动端由 `MobileWorkspaceContent` 交回标签列表），未提供时回退桌面 `ui.store.openTagIndex` 切到侧边栏「标签」Tab 并聚焦展开对应标签。图片导入复用 `useImportAssetBytesMutation` 写入仓库 `assets/`。
- **笔记类型一键互转**：`convert_note` 命令（`commands/note/convert.rs` → `note_service::convert_note_kind` → `note_files::convert_note`，写新扩展名文件后删除旧文件）把 `.md` ↔ `.gitnote` 原子转换。前端 `useNoteConversion` 编排：富文本经 `tiptap-markdown` 的 `getMarkdown()` 生成 Markdown；Markdown 经 `markdownToRichTextJson`（`features/richtext/utils/markdownConversion.ts`，`new Editor` + `tiptap-markdown` 解析字符串 content）生成 TipTap JSON；`utils/conversionLoss.ts` 静态检测损失项并随确认框逐项提示（双链已保留不列为损失，frontmatter 仅在 `tags` 之外仍有字段时提示）；成功后刷新列表/树并 `onOpenNote` 打开新路径（不生成提交）。工具栏入口：Markdown 顶部栏「转换为富文本」、富文本内工具栏「转换为 Markdown」。
- **导入笔记（Markdown）**：统一创建菜单「导入笔记」经文件选择器（`.md` / `.markdown`）读取本地文件文本，前端 `useImportNoteMutation` 调用 `import_note` 命令（`commands/note/import.rs` → `note_service::import_note` → `note_files::unique_note_path` + `write_note`）把内容写入当前目录，扩展名归一化为 `.md`、重名自动追加序号，并经 `wiki_frontmatter::ensure_empty_tags_frontmatter` 补空 `tags: []`（已有 `tags` 或非法/未闭合 frontmatter 保持原样）；成功后刷新列表/树并 `onOpen` 打开新笔记（不生成提交）。目标目录由创建菜单所在节点（`createDir` / 目录节点 path）经 `onRequestImportNotes(dir, files)` 逐层传入，路径穿越与隐藏段由既有 `validate_rel_path` 拦截；与「导入文件」（`features/asset` → `assets/` 附件）分流，导入的笔记进入列表/搜索/双链索引。
- **导入文档（桌面端 PDF / Word）**：`features/document-import` 提供统一链路「选择文件 → 本地解析 → 预览确认 → 原子落盘 → 打开笔记」。`selectNoteImport` 用 `isMobileApp()` 做能力闸门：移动端只接受 Markdown，桌面端允许单个 `.docx` / 文本型 `.pdf`；移动壳隐藏文档格式，Hook 层再次拒绝，避免只靠 UI 隐藏。`.docx` 在 Web Worker 中由 Mammoth 转为 HTML（Worker 不可用回退主线程），主线程用 Turndown + GFM 插件生成 Markdown；内嵌图片转为 `gitnote-asset://<序号>` 占位符，仅保留最终 Markdown 实际引用的图片，并重排为连续索引。`.pdf` 使用 `pdfjs-dist/legacy` 按文本项坐标重建行/段落、清理跨页重复页眉页脚、页间插入 `---`，扫描件只提示未识别到可编辑文字（不做 OCR）；`cmaps/` 与 `standard_fonts/` 由 Vite 在开发态中间件、构建态静态资源发布为 `/pdfjs/`。转换全程本地完成、不联网，拒绝 `.doc` / `.docm`、加密文档与超过 30 MB 的源文档，单图 20 MB / 最多 100 张 / 总量 80 MB，并过滤脚本、样式、iframe 与 `javascript:` / `data:` / `file:` 链接。
- **文档原子写入**：预览确认后 `noteApi.importDocument` → `import_document` 命令（`commands/note/import_document.rs` → `document_import_service`）先校验正文、资产数量/大小与目标路径，再按 `gitnote-asset://<n>` 精确替换为 `assets/` 下的唯一相对路径：先逐张写图片，最后经 `ensure_empty_tags_frontmatter` 补空 `tags: []` 后用 `write_text_new` 写笔记；任一步失败删除本次创建的图片与笔记，避免半篇笔记或孤立资产。成功后返回 `NoteMeta`，前端失效 `notes` / `tree` / `wiki` / `sync` 查询并打开新笔记；不自动生成 Git 提交，版本化继续走手动提交或同步前兜底。
- **长耗时 IPC**：Git / 文件 / 网络类 Command 统一通过 `async command + spawn_blocking` 执行，避免阻塞前端渲染与交互。
- **Markdown 预览管线**：`MarkdownPreview` 统一使用 `remark-gfm`、`remark-math`、`remark-frontmatter` 与自定义 `remarkCallouts` / `remarkRemoveFrontmatter` / `remarkWikiLinks` 插件；Frontmatter 仅展示标量/简单数组 Properties，不进入正文与索引，Callout 通过 `data-callout` 映射主题样式；`remarkWikiLinks` 把正文文本节点中的 `[[目标#标题|显示]]` 转为 `wiki:` 链接（跳过代码、公式、frontmatter、已有链接与 `![[嵌入]]`），由预览层拦截点击跳转。原始 HTML 默认不解析，扩展必须先经过安全边界评审。预览阅读排版限制行宽并水平居中（`.markdown-body` 72ch + `mx-auto`）；Markdown 预览与富文本编辑均支持左侧大纲栏（复用 `NoteOutline` 渲染 `note-outline-rail` 侧栏），Markdown 经 `extractOutline` 提取、富文本经 `extractRichTextOutline`（TipTap JSON 标题遍历）提取，点击标题滚动定位。
- **预览同步滚动**：分栏模式通过 `MutationObserver` 与 `ResizeObserver` 更新 Markdown 行号锚点，滚动事件在浏览器中用 `requestAnimationFrame` 合帧，并保留 jsdom/不支持 RAF 环境的同步回退以保证可测试性。
- **编辑器工作区偏好**：`features/note/utils/editorPreferences.ts` 按仓库路径 + 笔记路径隔离保存视图模式、分栏比例及两侧滚动位置；`useEditorPreferences` 仅负责本地 UI 偏好，不进入 TanStack Query 或笔记正文。编辑器 / 预览的阅读主题由 `stores/ui.store.ts` 持久化，使用局部 CSS 变量映射到当前笔记工作区，不影响应用其他页面。
- **软件更新链路**：`features/update` → `src/api/update.api.ts` → 桌面端自定义命令 `check_desktop_update`（`commands/update_source.rs`，复用 `tauri-plugin-updater` 的 `UpdaterExt` 检查与验签 / 安装能力）与 `install_desktop_update`（`commands/update_desktop.rs`，断点续传下载 + 验签 + 安装）→ 公开分发仓库 `wzy-777/GitNote-Releases` / `Zhiyuan_WZY/GitNote-Releases`。更新源偏好存于 `stores/update-source.store.ts`（localStorage，`auto | github | gitee`，默认 `auto`，设置 → 软件更新可切换）。`auto` 在 `commands/update_source.rs` 中并发执行两个更新源的 updater 检查（共用 5 秒检查超时），最先成功返回者胜出，先完成者失败则继续等待另一个；显式 `github` / `gitee` 只检查该镜像。GitHub 清单走 `releases/latest/download/latest.json`，Gitee 清单走 web raw `https://gitee.com/Zhiyuan_WZY/GitNote-Releases/raw/master/latest.json`（匿名 302 到 Gitee CDN；Gitee API v5 的 `raw/latest.json` 匿名访问返回 401，不能使用）。检查命中后返回的 Update 资源（含 rid）由自定义命令 `install_desktop_update`（`commands/update_desktop.rs`）下载安装：以 reqwest 流式写入 `app_cache_dir/updates/gitnote-desktop-<version>.part`（`services/update_desktop.rs`，沿用 `update_transfer` 的 Range / 206 / 200 / 416 续传决策与 `PartWriter` 互斥写入，地址白名单限定公开分发仓库，连接 15s / 读取空闲 60s 超时，Channel 回传进度），断流且已有新字节时自动续传（最多 3 次；`Accept-Encoding: identity`，正式运行校验最终响应仍为 HTTPS），随后在后台线程读取整包并调用 updater 插件的 `Update::verify` 做 minisign 签名校验（失败则删除分片并从头重下一次，二次失败返回 `UPDATE_7005`）与 `Update::install` 安装；重试前先本地验签已有分片，完整则免联网直接安装（避免 Gitee 200 截断完整分片）；安装成功后才删除分片（Windows 上成功安装会直接退出进程，分片留待下次下载新版本时由 `clear_stale_parts` 清理；安装失败保留分片供重试）。前端安装失败时保留 pendingUpdate 与 Update 资源，弹窗与设置页「重试」复用同版本 rid 直接继续断点续传（此前失败即清空 pendingUpdate 导致重试不可用，设置页「重试」此前误走重新检查更新）。下载失败时前端自动以另一镜像再检查并重试同版本（同版本分片共享，可跨镜像续传）。`latest.json` 与安装包使用签名密钥，源码仓库可保持私有，客户端只匿名访问公开分发仓库。发布流水线在源码仓库完成构建后，把资产同步到两个公开分发仓库并分别生成对应下载地址的清单；`notes` 取自 Release 正文的「更新内容」段落，清单缺少 `notes` 时 API 层回退读取公开分发仓库 Release 正文（优先命中镜像，失败再试另一个），回退失败静默降级而不影响更新提示。展示层按当前语言截取更新内容，并用 react-markdown 渲染（不解析原始 HTML）；取不到说明时展示占位文案。更新状态收敛在 `features/update/stores` 的局部 Zustand store（`desktop-update.store.ts` / `mobile-update.store.ts`），不写入业务仓库；私钥只存在 GitHub Actions Secret。
- **AI 能力链路**：`features/ai` 提供可选的写作增强与知识问答（P0-AI-1 ~ P0-AI-4 / P1-AI-1/2/3，详见 `docs/AI_PRODUCT_DESIGN.md`）。配置入口 `settings/AiSettings` → `useAiSettingsDraft`（本地草稿）+ `useAiConfig`（Query）→ `ai_get_config` / `ai_save_config`（`commands/ai/config.rs`）→ `ai_service` → `ai_store`：v2 非敏感配置（多 Provider、多模型、默认模型）存 `ai.json`，v1 单配置首次读取时自动迁移；API Key 按 Provider 经 `SecureStore` 写入平台系统安全存储，前端永远拿不到明文。请求入口接受可选 `modelId`；Rust 侧 `AiSettings::resolve_model` 校验全局启用、Provider 启用、模型启用和默认/临时选择，再解析为运行时 `AiConfig`。编辑器 AI 写作（润色/翻译/缩写/扩写/续写/摘要）由 `useAiWrite` 编排：动作菜单（含 `AiModelSelect`）→ 流式请求（`ai_generate_stream`，`commands/ai/generate_stream.rs` → `ai_service::generate_stream`；摘要动作的源为整篇笔记，确认后由宿主 `upsertFrontmatterSummary` 写入 frontmatter）→ `repositories/llm.rs` 的 `LlmClient`（`OpenAiCompatClient`，ureq 调 OpenAI 兼容 `chat/completions`，Ollama 走 `/v1` 端点；非流式超时 90s，流式 180s）。前端经 `api/ai.api.ts` 的 `streamRequest` 用 Tauri `Channel` 逐块接收 SSE 增量（打字机效果），`AiPreviewDialog` 边生成边展示，确认后由 `editorAdapters`（Markdown dispatch / TipTap insertContentAt）落笔，进入现有 3s 防抖保存与 Git 提交链路。标题/大纲建议（P1-AI-3，Markdown）由 `useAiSuggest` 编排：流式生成 → `utils/titles.ts`（纯函数 `parseTitleSuggestions` 清洗候选 / `applyTitleToMarkdown` 替换首行标题）与 `AiSuggestDialog`（标题候选单选应用 / 大纲预览插入文末）；大纲源文本截断 6000 字符控 token。AI 问答（`AskAiPanel`，开关为 `ui.store` 全局态）→ `ai_chat_stream`（`commands/ai/chat_stream.rs` → `ai_service::chat_stream`）：「当前笔记」上下文由前端拼系统提示，「当前笔记 + 全库检索」由 Rust 侧 `inject_context` → `retrieve_context` 调 `search_service` 取 top-k（默认 5）命中笔记段落拼入系统消息；回答以 Markdown 渲染（react-markdown + remark-gfm，不解析原始 HTML）。设置页可用 `ai_fetch_models` 读取 OpenAI 兼容 `/models` 目录。错误域扩展 `AI_6xxx`（`domain/error.rs`），网络类错误标记 `retriable`。
- **MCP 集成（外部 Agent，桌面端）**：设置页「MCP 集成」→ `useMcpSettings` → `mcp_status` / `mcp_set_enabled` / `mcp_set_port` / `mcp_rotate_token` / `mcp_install_integration` / `mcp_remove_integration` / `mcp_install_detected` → `services/mcp`。服务默认关闭，只绑定 `127.0.0.1`，`POST /mcp` 同时兼容 MCP `2026-07-28`（无 initialize、每请求 `_meta`）与 `2025-11-25` / `2025-06-18` / `2025-03-26`（initialize）；Bearer Token 存 SecureStore，仅在首次生成/轮换时一次性返回给设置页。工具为 `list_notes` / `read_note` / `search_notes` / `create_note` / `update_note` / `append_note` / `patch_note`，写工具仅接受 `.md`，使用 `expectedRevision` 乐观并发；写前检查 `DraftState` 并获取 `RepoWriteLock`。显式写入的 Markdown 经 `wiki_frontmatter::ensure_empty_tags_frontmatter` 补空 `tags: []`，避免被当作无 `tags` 字段的历史笔记回退正文标签；写入成功后广播 `mcp:notes-changed`，`McpChangeBridge` 合并 300ms 内事件并失效工作区查询、在无脏草稿时重载编辑器。不自动提交 Git；移动端不监听、不展示入口。`services/mcp/integrations/` 按客户端适配器直接合并写入 Claude Code / Codex / Cursor / VS Code / Windsurf / Cline 的配置文件（只改 `gitnote` 条目、解析失败不覆盖、原子写；Codex 用 `toml_edit` 保留注释与格式），轮换 Token 或改端口后自动同步已配置客户端；Claude Desktop 的远程连接器通过其 Connectors UI 添加，不写 `claude_desktop_config.json`。
- **导出 PDF（打印链路，P1-12）**：`features/export` 提供导出能力——编辑器工具栏「导出 PDF」→ `usePdfExport`（打开前先 flush 落盘）→ `PdfExportOverlay` 全屏 A4 浅色打印预览（Portal 到 body，z-index 80；顶部按隐藏标题栏预留 `data-tauri-drag-region` 空条避免与 macOS 系统按钮重叠；`features/export/export.css` 用 CSS 变量覆盖浅色 Token 并定义 `@media print`：隐藏 `#root`、拖拽区与工具栏、把预览恢复为静态文档流以支持多页分页，`@page` 设置 A4/页边距）。Markdown 笔记复用 `MarkdownPreview` 既有渲染管线（KaTeX / Mermaid / 代码高亮 / 图片 / 双链全部保留）；富文本经纯函数 `richTextJsonToHtml`（`utils/richTextHtml.ts`，临时 `new Editor` + `createRichTextExtensions(repoPath)` 解析 `.gitnote` JSON 后 `getHTML()`，图片按仓库相对路径解析为本地资产 URL）。打印按钮调用 `print_current_page` 命令（`commands/print.rs`）走 wry WebView 原生打印（macOS 原生打印面板 / Windows `window.print` / Linux GTK 打印对话框，可在其中选择“存储为 PDF”），失败时前端回退 `window.print()`；打印前临时把 `document.title` 设为笔记名作为建议文件名；不产生中间文件、不写 Git 仓库。
- **笔记收藏（Git 元数据，P1-13）**：`features/favorites` 提供收藏索引——目录树右键收藏 / 取消收藏，侧边栏「收藏」展示可打开的收藏列表。Rust `note_favorite_service` 把收藏写入仓库 `.gitnote/favorites.json`（隐藏文件 + `schemaVersion` + 仓库相对路径，去重并保留收藏顺序），因此状态属于笔记库数据，可随 Git 提交与多端同步；列表命令只返回仍存在的笔记，移动 / 删除后的失效路径在下次切换收藏时自动清理。前端走 `favorite.queries`（TanStack Query）→ `favorite.api` → `list_favorite_notes` / `toggle_note_favorite`，成功后失效索引并提交 `note: favorite <path>` / `note: unfavorite <path>`。
- **最近笔记（本机 UI 态，P1-14）**：`features/recent` 提供最近面板。打开笔记时由工作区编排层写入全局 UI store；路径按仓库隔离并持久化到本机 `localStorage`，不进入 Git 数据。TanStack Query 的笔记列表是存在性的权威来源，面板先保留本机打开顺序，再按最近修改补充未打开笔记，并自动过滤移动 / 删除后的失效记录。
- **界面语言**：`stores/ui.store.ts` 持久化 `zh-CN` / `en-US` 显示偏好；`i18n/` 集中维护翻译键与插值，不让组件散落硬编码文案。`AppProviders` 同步 `<html lang>`，保证屏幕阅读器使用正确语言。
- **表格就地编辑（Markdown 软渲染）**：软渲染表格由 `softRender/widgets/tableWidget.ts` 的可编辑 `WidgetType` 承载——`toDOM` 把表格源码解析为 contentEditable 表格 + 悬浮工具条（新增/删除行列、删除表格、源码编辑），单元格静态显示交给 `widgets/tableInline.ts`：复用 `@lezer/markdown` + `GFM` 解析行内语法，用 DOM API 生成加粗/斜体/删除线/行内代码/链接节点（不拼接 HTML），并记录「渲染文本偏移 → 源码偏移」索引；聚焦时切回源码文本供原生编辑，blur 后重新渲染，点击位置按索引映射回源码光标，避免切换后跳位。单元格编辑在 input 时维护模型、blur/Enter/Tab 提交，经纯函数 `serializeMarkdownTable`（`utils/table.ts`）序列化回 Markdown 并保留对齐分隔行（`---` / `:---` / `---:` / `---:`），`escapeCell` 转义竖线/反斜杠保证 round-trip；提交经 `EditorView.findFromDOM` dispatch 源码替换，并以 `pendingFocus`（source 匹配）在新 widget 重建后恢复焦点。编辑/增删行/增删列/删除/切源码作为策略表 `OPS`/`tableAction` 分发，widget `ignoreEvent()` 返回 true 拦截点击，避免光标误入源码。
- **Markdown 诊断（`features/diagnostics`）**：纯函数诊断（`utils/diagnostics.ts`，覆盖未闭合围栏、表格结构、frontmatter、图片引用）+ `useMarkdownDiagnostics` 合并异步断链结果（新命令 `asset_exists` 批量校验仓库相对文件存在性，非法路径视为不存在）；格式工具栏右侧入口展示计数与下拉列表，点击问题项按行号定位到编辑器。诊断只读、不写库，供编辑时即时提示。
- **端到端测试**：`e2e/`（Playwright）+ `src/e2e/`（浏览器内 IPC mock：`backend.ts` 命令策略表 + `ipcMock.ts` 安装器）。运行方式：`pnpm test:e2e`（自动启动 Vite dev，浏览器走 `?e2e` 启用 mock，仅 `import.meta.env.DEV` 生效，生产构建不包含）；完整 Tauri WebDriver 运行需 `cargo install tauri-driver` 并在真实 `tauri dev`/打包应用上执行同一批 spec（IPC 边界一致，断言无需改动）。
- **首屏体积**：KaTeX 从静态导入改为 `math.ts` 内懒加载（`import("katex")` + 样式并行，渲染前先显示源码占位、异步替换）；入口不静态依赖 katex/mermaid/lowlight/TipTap，重依赖均按动态分块加载。Rust/其余依赖与工具链无新增。
- **wiki 反链与出链增强**：`WikiLinkContext` 增加行号并改为逐行多条（单目标 ≤ 20 防 DTO 膨胀），`wiki_service::extract_link_contexts` 用逐行目标提取 + HashMap 计数；前端 `backlinkContextsOf` 过滤解析到当前笔记的上下文，反链按笔记分组展示多条带行号摘要。出链对未创建目标提供一键创建：`wikiCreatePath`（纯函数，清理保留字与非法段）→ `create_note`（内容 `# 目标名`，标题即目标，创建后 wiki 索引失效重取即变为可跳转）。笔记创建/更新/删除/移动/转换/导入 mutation 均失效 `["wiki"]` 索引，保证双链即时解析。

- **桌面生命周期（单实例 / 开机自启动）**：`tauri-plugin-single-instance` 在启动最开始注册，重复启动的新进程把参数转发给已运行实例后立即退出，回调经 `platform::tray::reveal_main_window` 从托盘恢复并聚焦主窗口；`tauri-plugin-autostart` 仅桌面端初始化，`commands/autostart.rs` 的 `autostart_status` / `autostart_set_enabled` 直接读写操作系统登录启动项（Windows Run / macOS LaunchAgent / Linux autostart），状态以系统为准、不写 `gitnote.json`；设置页「通用」的 `StartupSettings` 仅在桌面壳渲染，失败以 `IO_5001` 回显并保留原状态。
- **快速捕捉（`features/capture`，Desktop + Android）**：桌面端 `tauri-plugin-global-shortcut` 只由 Rust 注册，前端不直接持有全局快捷键权限。`platform/capture_shortcut.rs` 维护「当前实际注册值 + 错误」状态：启动注册失败静默降级并标记不可用，不影响其他功能；设置页修改时先注册新组合，成功才写入 `gitnote.json > captureShortcut`，失败恢复旧组合并返回 `CAPTURE_10001`。快捷键与托盘「快速捕捉」统一 `reveal_main_window` 后发送 `capture:open`，前端 `CaptureRoot` 挂在工作区壳层并打开唯一捕获框。保存走 `capture_create`：Rust 侧 `capture_content` 负责首行标题、80 字上限、32 字 slug、`inbox/YYYY-MM-DD-HHmmss-<slug>.md` 与重名序号，`capture_service` 组合 `title` frontmatter、原始正文、链接、图片与去重后的 `#tag` 行；正文不自动整形，失败返回错误但前端保留输入。写入是纯本地文件操作，不触发网络，也不建立独立同步队列——未提交变更继续走既有 Git 状态与「一键同步」兜底提交。

- **Android 分享 intake（`features/capture` + `ShareIntake.kt`）**：`MainActivity` 在 `onCreate` 与 `onNewIntent` 都调用 `ShareIntake.accept`，只接受单条 `ACTION_SEND` 的 `EXTRA_TEXT` 与单张 `EXTRA_STREAM`。Kotlin 侧把文本/主题/图片元数据写入 `cacheDir/gitnote-share/<id>.json`（临时文件 + `fsync` + rename），`content://` 图片流式复制到同目录并限制 20MB，全部成功后才落清单；同一 Intent 用私有 extra 标记避免重入。前端在启动与窗口重新聚焦时调用 `capture_pending_share` 读取最旧一条，确认后才 `capture_create`（以 `share_intake_id` 导入图片到仓库 `assets/`），成功或明确取消再 `capture_ack_share`；无仓库或保存失败时不 ack，下次启动仍可恢复。前端不发原图字节，Rust 只读取 cache 内且 canonical path 校验通过的清单/图片。

- **双链 2.0（`features/wiki` + `services/wiki_parser`）**：`NoteWiki` 增加 `aliases` 与 `headings`，`WikiLinkContext` 增加 `heading`。Markdown 侧从 frontmatter 解析 YAML 数组、内联数组与单个字符串别名，标题扫描跳过 frontmatter 与围栏代码并剥离行内 Markdown；`.gitnote` 从 TipTap JSON 的 heading 节点提取标题。前端 `parseWikiTarget` 统一拆出名称与标题，`resolveWikiTarget` / `resolveWikiTargetByIndex` 按「标题 → 别名 → 文件名」忽略大小写解析；标题命中后由 `findWikiHeading` 定位，Markdown 跳源码行，富文本按标题节点序号兜底。别名编辑只写 Markdown frontmatter（`features/wiki/utils/aliases.ts`，YAML round-trip，富文本不提供别名编辑）；`[[笔记#` 补全从同一 wiki 索引取标题。

- **未链接提及与转换（按需扫描）**：`wiki_unlinked_mentions(path)` 只在双链面板打开时调用，不扩大常规 `wiki_index`。Rust 以目标笔记的标题、别名和文件名为候选词，最长优先、拉丁词要求边界、候选词至少 2 字符；Markdown 先用 `wiki_mention_mask` 掩掉 frontmatter、围栏/行内代码、URL、Markdown 链接、已有 `[[双链]]`、标签与公式，富文本逐文本节点用同一套行内掩码。结果为 `UnlinkedMentionsResult { items: Vec<UnlinkedMention { sourcePath, sourceTitle, term, line, snippet, occurrence }>, truncated }`：每篇来源最多 100 条，超出时 `truncated=true`，排除目标自身。`wiki_convert_mentions` 接收 `{ sourcePath, term, occurrence, targetPath }` 数组，先重新扫描所有来源校验每个 occurrence；任一失效返回 `WIKI_10001` 且整批不写。校验通过后 Markdown 从后往前替换原文，富文本按文本节点路径从后往前替换并写入 `wikiLink` mark，最后统一写盘；前端 mutation 成功后等待 `note-content` 重取再结束，并失效笔记、目录、wiki 索引与未链接提及查询，避免编辑器回显旧内容。逐条与「全部转换」（二次确认）共用同一命令；面板支持提及筛选与错误 / 重试 / 截断提示。

- **标签与双链阶段一 / 阶段二基础（`features/wiki` + Rust wiki 服务）**：Rust 新增 `services/wiki_frontmatter.rs`（`serde_yaml` 统一解析顶层 `title` / `aliases` / `tags`；`ensure_empty_tags_frontmatter` 供新建 / 导入 / MCP 写入补空 `tags: []`；`body_and_line_offset` 供搜索校正行号）、`services/wiki_refactor_service.rs`（`wiki_rewrite_references` 重写全库双链目标，保留 `#标题` / `|显示文本` / 表格转义，仅改 Markdown 与 `.gitnote` 文本节点并跳过代码等掩码区间）、`services/note_batch_service.rs`（`batch_update_notes` 最多 5000 条，校验重复 / 非法路径，先读取旧内容，写失败按已写列表尽量回滚）；命令 `commands/note/wiki_refactor.rs` 与 `commands/note/batch_update.rs` 均获取 `RepoWriteGuard`，Controller 只做参数整理。`domain/search.rs` 的 `SearchResult` 增加 `tags`，`SearchFilters { kind, directory, tags }` 与 `search_service` 先过滤再截断，`tag:` 语法在前端与后端同口径。前端新增 `softRender/utils/frontmatter.ts` + `widgets/frontmatter.ts`（frontmatter 折叠 widget）、`note/utils/remarkWikiLinks.ts`（预览双链插件）、`richtext/extensions/markSync.ts`（tag / wikiLink mark 属性同步）、`wiki/utils/tagContent.ts`（YAML Document 保留注释写 tags）、`tagOps.ts`、`tagFilter.ts`、`tagSyntax.ts`、`renameRefs.ts`、`diagnostics.ts`，组件 `TagManagerDialog`、`TagFilterPanel`、`TagIndexRows`、`WikiDiagnosticsSection`，Hook `useTagManager` / `useWikiRenameRefs`；`RenameNoteDialog` 与 `useNoteTitle` 在改名 / 移动成功后调用 `wiki_rewrite_references` 并提示结果。预览 / 软渲染 / 编辑器共享「标签窗口为唯一标签入口」约束：正文手打 `#tag` 不进入索引（历史无 `tags` 字段的 Markdown 读取回退）；`markSync` 只在编辑态保持 mark 属性与可见文本一致，不新增存储字段。后端单元测试覆盖 frontmatter 解析 / 补空 / 安全写入、批量回滚、重命名重写、搜索过滤 / frontmatter 不命中、未链接提及上限与富文本纯文本拼接；前端单测覆盖标签语法 / 治理 / 筛选、链接诊断 / 重命名计划、frontmatter 折叠 / 双链预览插件、mark 同步与转换损失提示；E2E mock 适配新命令与面板状态。

- **AI 结构化引用（`features/ai` + `services/ai_context`）**：`retrieve_context` 返回 `Vec<ContextSnippet { index, path, heading, line, text }>`，仍保持 top 5、单段 1200 字；Markdown 用命中行前方最近标题补 `heading`，`.gitnote` 用纯文本行号并在同一份纯文本上截取上下文。只有「全库」范围检索并产生引用，「当前笔记」返回空数组。`render_context` 为来源编号并要求模型用 `[1]`、`[2]` 标注；`ai_chat_stream` 先发 `citations` 事件再逐块发 `delta`，最终 `AiChatReplyDto { text, citations }` 与事件携带同一份来源。前端 `useAskAi` 把 citations 随每轮 assistant 消息保存（发给 Rust 的历史仍只有 `role/content`）；`citedIndices` 只保留回答中实际出现且落在来源范围内的编号，`AiCitationList` 展示已引用芯片与「本次全部来源」折叠区，漏标时提示但绝不隐藏来源。点击芯片先 `flush()` 当前草稿，再经 `session.store.navigateTo` 打开目标：Markdown 优先 `line`、其次标题；富文本优先 `quote` 在 TipTap 文本节点中定位，标题兜底。跨端共用同一 `NoteNavigationTarget { path, heading?, line?, quote? }`，桌面与移动只负责各自的滚动/聚焦实现。

- **低成本编辑手感（`features/note` + `features/search` + `stores`）**：`ui.store` 持久化 `focusMode` / `typewriterMode`；`hooks/useFocusModeShortcut.ts` 提供 `Mod/Ctrl+Shift+F`。`EditorStatusBar` 只消费 `utils/editorStats.ts` 的纯统计数据，Markdown 行列来自 CodeMirror 键控 transient state，富文本行列来自 `useRichTextEditor` 的 update / selectionUpdate 回调；切换笔记时由 `notePath` 键控状态即时回退默认值，不在 effect 内同步 setState。`hooks/typewriter.ts` 为 CodeMirror 提供输入后光标居中扩展，TipTap 侧在 `useRichTextEditor` 的 update 回调内用 `requestAnimationFrame` 居中 caret。桌面 `WorkspaceLayout` / `WorkspaceColumns` 仅在 `focusMode && currentNotePath` 时隐藏导航轨、目录栏和分割线；移动 `MobileWorkspaceTopBar` 只渲染返回与退出专注两个动作，移动壳不 import 桌面壳。`session.store` 维护最多 50 条 `noteHistory` 与索引，`useNoteNavigationHistory` 在后退 / 前进前 flush 草稿并绑定 `Mod-[` / `Mod-]`；切换仓库与 reset 清空历史。搜索侧 `features/search/utils/filters.ts` 提供类型 / 目录过滤、目录 facet 与安全高亮片段，`useSearchResultFilters` 用派生值自动忽略失效目录，`SearchFilterBar` 同时供目录搜索与命令面板使用；高亮以 `<mark>` 片段渲染，不引入 `dangerouslySetInnerHTML`。

- **Desktop Impact / Mobile Impact（低成本编辑手感轮）**：Desktop 专注模式隐藏导航轨与目录栏，保留三栏默认体验；Mobile 专注模式使用精简顶栏并继续单栏路由。共享 UI store、编辑器状态、导航历史与搜索筛选保持平台中立，差异只落在两个壳层的可见性编排；`e2e/editor-feel.spec.ts` 在 1280px 与 390px 视口各跑一遍覆盖上述闭环。

- **Desktop Impact / Mobile Impact（快速捕捉 / 双链 2.0 / AI 引用轮）**：Desktop 新增全局快捷键插件、托盘入口、设置页「通用」分组与统一捕获框，并复用既有三栏工作区；Mobile 新增 Android 分享入口、cache intake 与启动/回焦确认流程，继续使用单栏壳与既有保存链路。共享层（capture API/DTO、wiki 解析与面板、AI citations 与导航）保持平台中立，两端差异只落在 `platform/capture_shortcut.rs`、`ShareIntake.kt` 与前端壳层挂载点；iOS 分享扩展与 `ACTION_SEND_MULTIPLE` 不在本轮范围。

## 6. Android HTTPS 信任链（平台专属）

### 共享代码块 UI（features/code-block）

软渲染代码块的渲染态与编辑态共用“顶栏 + 正文行号 + 底部横向滚动条”的浅灰圆角卡片：顶栏提供折叠、语言选择与复制（渲染态额外有自动换行）；两态共用同一组高度 token，聚焦只切换 DOM 形态，不改变卡片外高。只有横向溢出的代码块才渲染底部滚动条，无溢出时只保留 12px 底部留白；有溢出时默认隐藏，鼠标悬停该代码块或键盘聚焦时显示，进入编辑态后常显，避免多个代码块同时出现灰条。滑块使用低对比混色，仅在拖动或悬停时加深；语言下拉在悬停/聚焦时只改变文字颜色，不显示边框或底色。编辑态不继承 CodeMirror 的全局 `lineWrapping`，长行保持单行并在代码行内横向滚动；同时覆盖 CodeMirror 按最长行写入的 inline `flex-basis`，把 `.cm-content` 锁回视口宽度，避免长代码撑宽整个编辑器、在移动端裁掉顶栏操作。语言下拉只替换围栏 `CodeInfo`，未选择语言时插入默认语言，不修改正文；刻意不提供“默认主题”选择器。

Markdown React 预览、CodeMirror 软渲染 Widget 与 TipTap NodeView 共用阅读式容器、复制/自动换行控件和自定义横向滚动控制。Markdown 预览与富文本的滚动轨道在鼠标设备上仅随代码块悬停/键盘聚焦显现，触屏常驻；软渲染卡片底部轨道仅在编辑态显示。内容 DOM 仍由各自宿主管理，共享适配器只挂载操作区；复制回调读取宿主原始代码。自动换行只切换当前块的 DOM class，是组件生命周期内的临时展示状态，不进入 Markdown 文本、TipTap JSON、自动保存或 undo history。CodeMirror 尺寸变化后请求重新测量；TipTap 控件和滚动区 non-editable，语言选择以 NodeView 位置更新原有语言属性。ResizeObserver、MutationObserver 和复制反馈计时器随组件卸载清理。打印样式隐藏操作控件和滚动条，长行折行；静态序列化不携带交互 UI 或换行状态。不新增 IPC、Rust Command、持久化 Store 或笔记格式字段。

- **问题根因**：`openssl-src` 在 Android 上固定给 OpenSSL `Configure` 传 `no-stdio`，`BIO_new_file` 退化为空实现，libgit2 无法读取任何文件型信任库；同时 Android 系统 CA 目录使用 OpenSSL 1.0 的旧式 subject hash，与 OpenSSL 1.1+ 的目录查找不兼容。两者叠加会导致所有 HTTPS 证书校验失败。
- **实现**：`repositories/ca_bundle.rs` 在首个网络操作前把 `/apex/com.android.conscrypt/cacerts`（Android 14+）或 `/system/etc/security/cacerts` 下的 PEM 证书合并为去重后的单个 bundle（并附带 `sectigo_e46.pem` 兜底根），写入应用 cache 目录后通过 `git2::opts::set_ssl_cert_file` 交给 libgit2。证书链校验保持开启，不再对 `github.com` 放行。
- **构建要求**：Android 构建必须走 `pnpm android:dev` / `pnpm android:build`（`scripts/tauri-android.mjs` 注入 `OPENSSL_SRC_PERL=scripts/openssl-src-perl-wrapper.sh`，该包装脚本剥掉 `no-stdio`）。直接调用 `pnpm tauri android build` 会被 `src-tauri/build.rs` 拒绝，避免构建出无法校验 HTTPS 的包。
- **包名隔离**：`tauri.conf.json > bundle.android.debugApplicationIdSuffix = ".debug"`，debug 包名固定为 `dev.gitnote.app.debug`，release 保持 `dev.gitnote.app`，两者可同机并存、互不覆盖（应用数据目录、FileProvider authority 随之隔离）。Tauri CLI 会在 `android dev` / `android build` 时把该后缀同步写入 `gen/android/app/build.gradle.kts` 的 debug 构建类型，二者必须保持一致；debug 变体另用 `app/src/debug/res/values/strings.xml` 覆盖应用名为「GitNote Debug」，便于在桌面区分。
- **工具链版本（2026-11-06）**：Tauri 2.12.5 / CLI 2.12.4 / Wry 0.57.1；Android 使用 Gradle 9.8.2 / AGP 9.5.1 / Kotlin 2.2.10，compileSdk / targetSdk 37、Build Tools 37.0.0、NDK 30.0.16248370，minSdk 31（最低 Android 12），Tauri 配置与 Gradle 保持一致。AGP 9.5 官方最大支持 API 37，因此不使用已安装的 37.2 平台。Kotlin 与 AGP 自带运行时及 Tauri 2 官方模板对齐，不强升 Kotlin 2.4，避免已有 lint 分析 API 不兼容问题。
- **JDK 与 Gradle 迁移**：Android 包装脚本接受 JDK 17–25，优先保留兼容的 `JAVA_HOME`，否则优先发现 Android Studio JBR 25，再查找系统 JDK；CI 使用 JDK 25。Gradle Wrapper 固定发行包 SHA-256，Rust 构建任务改用注入的 `ExecOperations`，兼容 Gradle 9 移除 `Project.exec` 后的接口。
- **Tauri 2 插件兼容模式**：上游 Tauri 2.12 Android 模板仍要求 `android.builtInKotlin=false` 与 `android.newDsl=false`（原生库及插件仍应用 `org.jetbrains.kotlin.android`）。保留这两个官方兼容开关；不修改 Cargo 缓存中的第三方源码。全面迁移 AGP 内置 Kotlin / 新 DSL 随上游插件适配再进行。应用自身使用 `kotlin.compilerOptions`，不再使用已弃用的 `kotlinOptions`。
- **ndk-context 只能初始化一次（由 tao 负责）**：Tauri 2.12（tao 0.37.1）起，tao 在 `Rust::onCreate` 里用 `activity.getApplicationContext()` 初始化 ndk-context。`ndk-context 0.1.1` 的 `initialize_android_context` 内部是 `assert!(previous.is_none())`，**第二次初始化必定 panic，随后穿出 `extern "C"` 边界 `abort`（SIGABRT）**，表现为「一打开就闪退」，且 logcat 里只留 tombstone（`Java_..._Rust_onCreate` + `panic_cannot_unwind`），看不到 panic 文案——tao 的 stdout/stderr → logcat 重定向要等到 `onFirstActivityCreate` 才安装。因此 `MainActivity` **不得**再调用 `Keyring.initializeNdkContext`（v0.59.0–v0.60.0 的线上启动崩溃即此原因）；`platform/android_jni.rs` / `android_bridge.rs` 的 JNI 桥接直接用 tao 注入的同一个 Application Context，`android-native-keyring-store` 也读同一份 ndk-context。
- **启动期 panic 可观测性**：tao 的 stdout / stderr → logcat 重定向要等到 `onFirstActivityCreate` 才安装，`Rust::onCreate` 阶段的 panic 只留 tombstone、看不到文案。`platform/android_panic.rs` 在 `.so` 加载时（`.init_array` 构造器，早于任何 JNI 调用；`run()` 入口幂等兜底）安装 panic hook：文案按行切块写 logcat（tag `gitnote::panic`），并经 `android_set_abort_message` 写进 tombstone 的 `Abort message`；原 hook 保留，stderr / `RUST_BACKTRACE` 行为不变。
- **iOS 兼容基线**：共享 Tauri SDK 升级后按上游工具链要求使用 iOS 15.0 最低版本，`bundle.iOS.minimumSystemVersion`、Xcode 工程和 `project.yml` 保持一致，避免将按 iOS 15 编译的原生库链接到声明 iOS 14 的应用。
- **边界**：仅使用系统信任锚，不默认信任用户安装的 CA（与 Android `targetSdk ≥ 24` 默认行为一致）；后续如需企业代理，走 Android network security config 或 JNI `AndroidCAStore` 显式接入。
