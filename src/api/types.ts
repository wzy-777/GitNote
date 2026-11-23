/** 与 Rust 侧 domain/*.rs 的 DTO 保持结构一致（serde camelCase） */

/** 笔记类型：Markdown 源码 / 真富文本（TipTap JSON，`.gitnote`） */
export type NoteKind = "markdown" | "richText";

/** list_notes / create_note 返回的笔记元数据 */
export interface NoteMeta {
  /** 相对仓库根目录的路径，如 "daily/2026-08-30.md" */
  path: string;
  kind: NoteKind;
  title: string;
  updatedAt: number;
}

/** import_document 的内嵌图片输入：文件名 + 原始字节 */
export interface DocumentAssetInput { fileName: string; bytes: Uint8Array }

/** read_note 返回的完整笔记内容 */
export interface NoteContent {
  path: string;
  kind: NoteKind;
  content: string;
}

/** note_tree 的节点类型：目录 / 文件 */
export type NodeKind = "file" | "dir";

/** note_tree 返回的文件树节点（children 仅 dir 非空） */
export interface TreeNode {
  name: string;
  path: string;
  nodeType: NodeKind;
  children: TreeNode[];
}

/** sync_status / sync_now / git_pull / git_push 返回的同步状态 */
export interface SyncStatus {
  ahead: number;
  behind: number;
  hasUncommitted: boolean;
  conflicted: boolean;
}

/** 工作区待提交变更的状态（git_status_files 返回，与 Rust domain/sync.rs 一致） */
export type ChangedFileStatus = "added" | "modified" | "deleted";

/** reset_repo_history 返回的重置结果（与 Rust domain/history_reset.rs 一致） */
export interface HistoryResetReport {
  commitId: string;
  branch: string;
  /** 被清除的提交数 */
  erasedCommits: number;
  /** 唯一那次提交包含的文件数 */
  fileCount: number;
  /** 是否已强制推送到远端（本地仓库为 false） */
  pushed: boolean;
  /** 旧仓库目录清理失败：仓库同级目录仍留有 .gitnote-git-backup-* */
  backupCleanupFailed: boolean;
}

/** 工作区待提交变更文件（增/改/删，相对仓库根目录） */
export interface ChangedFile {
  path: string;
  status: ChangedFileStatus;
}

/** git_discard_changes 返回：丢弃本地改动的结果（与 Rust domain/discard.rs 一致） */
export interface DiscardReport {
  /** 已恢复到上次提交版本的已跟踪文件 */
  restored: string[];
  /** 已彻底删除的新增文件（无历史版本可恢复） */
  deleted: string[];
  /** 复核时已不再是待提交变更、被跳过的文件 */
  skipped: string[];
}

/** list_conflicts 返回：单个冲突文件的三栏合并素材（与 Rust domain/sync.rs 一致） */
export interface ConflictFile {
  /** 相对仓库根目录的路径，如 "daily/a.md" */
  path: string;
  /** 本地侧内容（index stage 2） */
  local: string;
  /** 远端侧内容（index stage 3） */
  remote: string;
}

/** validate_token 返回 */
export interface LoginDto {
  login: string;
}

/**
 * 单个托管平台的登录状态。
 * `id` 用普通字符串而非联合类型，便于后端追加平台（如后续的 AtomGit）。
 */
export interface HostingProviderDto {
  id: string;
  displayName: string;
  /** 该平台是否已保存可用令牌 */
  hasToken: boolean;
  /** 已保存的账号名（未登录为 null） */
  login: string | null;
  /** 创建 / 管理访问令牌的页面 */
  tokenPage: string;
  /** 是否支持应用内建仓 */
  supportsCreate: boolean;
}

/** auth_status 返回 */
export interface AuthStatusDto {
  /** 任一平台已配置令牌即为 true */
  hasToken: boolean;
  repoPath: string | null;
  providers: HostingProviderDto[];
}

/** AI Provider：统一 OpenAI 兼容 chat/completions 协议（Ollama 走 /v1 兼容端点） */
export type AiProvider = "openAiCompatible" | "ollama";

/** AI Provider 连接（不含明文 API Key） */
export interface AiProviderDto {
  id: string;
  provider: AiProvider;
  displayName: string;
  baseUrl: string;
  enabled: boolean;
  hasKey: boolean;
}

/** AI 模型：属于 Provider，可独立启停 */
export interface AiModelDto {
  id: string;
  providerId: string;
  modelId: string;
  displayName: string;
  enabled: boolean;
}

/** ai_get_config 返回（不含明文 API Key） */
export interface AiSettingsDto {
  enabled: boolean;
  providers: AiProviderDto[];
  models: AiModelDto[];
  defaultModelId: string | null;
}

/** ai_save_config 入参；Provider 不回传 hasKey */
export interface AiSettings {
  schemaVersion: 2;
  enabled: boolean;
  providers: Omit<AiProviderDto, "hasKey">[];
  models: AiModelDto[];
  defaultModelId: string | null;
}

/** ai_chat 的对话消息（与 OpenAI messages 结构一致） */
export interface AiChatMessage {
  role: string;
  content: string;
}

/** 全库问答的检索来源：编号从 1 起，与回答中的 [n] 一致。 */
export interface ContextSnippet {
  index: number;
  path: string;
  heading: string | null;
  line: number;
  text: string;
}

/** ai_generate / ai_chat 返回 */
export interface AiReply {
  text: string;
}

/** ai_chat 返回：回答 + 本次检索来源。 */
export interface AiChatReply extends AiReply {
  citations: ContextSnippet[];
}

/** ai_chat_stream 的事件：来源先于首个 delta 下发。 */
export type AiChatStreamEvent =
  | { kind: "citations"; citations: ContextSnippet[] }
  | { kind: "delta"; delta: string };

/** ai_generate_stream / ai_chat_stream 的增量块（Tauri Channel 下发） */
export interface AiStreamChunk {
  delta: string;
}

/** bind_repo / create_repo 返回 */
export interface RepoPathDto {
  repoPath: string;
}

/** search_notes 返回的单条搜索结果（与 Rust domain/search.rs 一致） */
export interface SearchResult {
  /** 相对仓库根目录的路径，如 "daily/2026-08-30.md" */
  path: string;
  title: string;
  /** 首个命中行附近的上下文片段 */
  snippet: string;
  /** 首个命中所在行号（1 起） */
  line: number;
  updatedAt: number;
}

/** git_file_history 返回的单条提交（与 Rust domain/history.rs 一致） */
export interface CommitInfo {
  id: string;
  shortId: string;
  message: string;
  author: string;
  /** 提交时间（Unix 秒） */
  timestamp: number;
}

/** diff 行类型 */
export type DiffLineKind = "added" | "removed" | "context";

/** git_file_diff 返回的单行（text 不含 +/- 前缀） */
export interface DiffLine {
  kind: DiffLineKind;
  text: string;
}

/** git_file_diff 返回：选中提交相对其父提交的单文件 diff */
export interface FileDiff {
  path: string;
  commitId: string;
  lines: DiffLine[];
}

/** git_repo_history 返回：Repo Git Graph 的一条提交（含其直接改动的文件） */
export interface RepoCommit {
  id: string;
  shortId: string;
  message: string;
  author: string;
  /** 提交时间（Unix 秒） */
  timestamp: number;
  /** 全部父提交 id（merge commit 有多个） */
  parents: string[];
  /** 相对首父提交直接改动的文件（A/M/D） */
  files: ChangedFile[];
}

/** import_asset / import_asset_bytes 返回：资产在仓库中的相对路径 */
export interface AssetInfo {
  path: string;
}

/** wiki_index 返回的单篇笔记（与 Rust domain/wiki.rs 一致） */
export interface NoteWikiDto {
  /** 相对仓库根目录的路径，如 "daily/2026-08-30.md" */
  path: string;
  title: string;
  /** 内容中提取的标签（已去重、小写归一化） */
  tags: string[];
  /** Markdown frontmatter aliases（富文本恒为空） */
  aliases: string[];
  /** 内容中 [[双链]] 目标（已去重，保留原始书写） */
  links: string[];
  /** 双链所在行的简短上下文，用于反向链接预览。 */
  linkContexts?: WikiLinkContext[];
  /** 标题索引：Markdown 为源码行号，富文本为标题节点序号。 */
  headings: WikiHeading[];
}

export interface WikiLinkContext {
  target: string;
  heading?: string | null;
  /** 双链所在行号（1 起） */
  line: number;
  snippet: string;
}

export interface WikiHeading {
  text: string;
  level: number;
  line: number;
}

/** 当前笔记被其他笔记正文提及但尚未链接的记录。 */
export interface UnlinkedMention {
  sourcePath: string;
  sourceTitle: string;
  term: string;
  line: number;
  snippet: string;
  occurrence: number;
}

export interface UnlinkedMentionRef {
  sourcePath: string;
  term: string;
  occurrence: number;
}

/** 快速捕捉设置与快捷键注册状态。 */
export interface CaptureSettings {
  shortcut: string;
  defaultShortcut: string;
  registered: boolean;
  error: string | null;
}

export interface CaptureInput {
  text: string;
  tags: string[];
  link: string | null;
  shareIntakeId: string | null;
}

/** Android 系统分享暂存项；图片只在 app cache 中。 */
export interface SharedCapture {
  id: string;
  text: string;
  subject: string | null;
  imagePath: string | null;
  imageName: string | null;
}

/** list_repos 返回的单仓库信息 */
export interface RepoInfo {
  id: string;
  /** 展示名（可重命名） */
  name: string;
  /** 本地克隆路径 */
  path: string;
  /** 远端 HTTPS 地址（bind 时记录） */
  remoteUrl: string | null;
  /** 远端所属托管平台 id；无远端或未识别的 host 为 null（不展示平台标签） */
  providerId: string | null;
}

/** get_repo_size 返回：当前仓库磁盘占用 */
export interface RepoSizeDto {
  bytes: number;
}

/** Space 形态：Notebook 承载笔记语义，SyncFolder 只做普通 Git 文件空间 */
export type SpaceKind = "notebook" | "syncFolder";

/** Space 身份状态；与 Rust `IdentityStatus` 及共享 fixture 一致 */
export type SpaceIdentityStatus = "valid" | "missing" | "invalid" | "unavailable";

/** space_list 返回的统一 Space 视图 */
export interface SpaceInfo {
  /** 稳定句柄：有身份时为 spaceId，旧笔记仓库为 `repo:<repoId>` */
  id: string;
  spaceId: string | null;
  kind: SpaceKind;
  name: string;
  remoteUrl: string | null;
  identity: SpaceIdentityStatus;
  active: boolean;
}

/** 登记 Sync Folder 的决策结果 */
export type RegisterSpaceDecision = "bind" | "idempotent" | "assign";

export interface RegisterSpaceResult {
  spaceId: string | null;
  decision: RegisterSpaceDecision;
  /** 身份写入后的本地提交；未分配或无需提交时为 null（不自动推送） */
  committed: string | null;
}

/** space_resolve_uri 返回：只含逻辑资源，不含本机绝对路径 */
export interface ResolvedSpaceResource {
  spaceId: string;
  spaceKind: SpaceKind;
  path: string;
  kind: "file" | "folder";
}

/** Sync Folder 目录项（space_list_entries 返回） */
export interface SpaceEntry {
  name: string;
  /** 相对 Space 根目录，`/` 分隔 */
  path: string;
  kind: "dir" | "file";
  size: number;
  modifiedAt: number;
  /** 扩展名启发式；决定 UI 是否提供文本预览 */
  isText: boolean;
}

/** export_diagnostics 返回：诊断包保存位置与内容清单 */
export interface DiagnosticsExportDto {
  path: string;
  bytes: number;
  files: string[];
}

/** export_conflicts 返回：冲突兜底导出的 zip 位置与条目 */
export interface ConflictExportDto {
  path: string;
  bytes: number;
  files: string[];
}

/** sync_now 进度（Tauri Channel 下发）：拉取阶段的自动重试 */
export interface SyncProgress {
  phase: "retrying";
  retry: number;
  maxRetries: number;
  delayMs: number;
}

/** support_info 返回：设置页诊断信息 */
export interface SupportInfoDto {
  logDir: string;
  loggingEnabled: boolean;
  logBytes: number;
}

/** 完整性问题严重度 */
export type IntegritySeverity = "info" | "warning" | "error";

/** 单项完整性问题 */
export interface IntegrityIssue {
  code: string;
  severity: IntegritySeverity;
  message: string;
  fixHint: string;
}

/** 仓库完整性检查报告 */
export interface IntegrityReport {
  ok: boolean;
  issues: IntegrityIssue[];
}

/** 备份阶段：扫描文件列表 / 写入压缩包 */
export type BackupPhase = "scanning" | "writing";

/** 备份进度事件（经 Tauri Channel 下发） */
export interface BackupProgress {
  phase: BackupPhase;
  processed: number;
  total: number;
}

/** 整库备份导出结果 */
export interface BackupExportDto {
  path: string;
  bytes: number;
  fileCount: number;
  totalBytes: number;
}

/** 从备份恢复的结果 */
export interface RestoreResultDto {
  repoPath: string;
  name: string;
  fileCount: number;
}

export type { TaskBoardDto, TaskItemDto, TaskPriority } from "./task.types";
