import { create, type StoreApi } from "zustand";
import { createSpaceBrowserActions, type SpaceBrowserActions, type SpaceBrowserState } from "./spaceBrowserSlice";

export type Theme = "light" | "dark" | "system";
export type Locale = "zh-CN" | "en-US";
export type NoteTheme = "classic" | "paper" | "midnight" | "forest" | "solar" | "graphite" | "inkblue" | "warmdark";
export type NoteThemeScope = "content" | "workspace";
export type SidebarTab = "tree" | "recent" | "favorites" | "tags";
/** 最近打开记录条目；按仓库隔离保存到本机。 */
export interface RecentNoteEntry {
  path: string;
  openedAt: number;
}
/** 设置页左侧分类导航的激活项 */
export type SettingsTab = "general" | "repositories" | "appearance" | "ai" | "mcp" | "updates";

/** 主题偏好持久化键（localStorage，纯前端全局 UI 态） */
export const THEME_STORAGE_KEY = "gitnote.theme";
export const LOCALE_STORAGE_KEY = "gitnote.locale";
export const NOTE_THEME_STORAGE_KEY = "gitnote.note-theme";
export const NOTE_THEME_SCOPE_STORAGE_KEY = "gitnote.note-theme-scope";
export const SIDEBAR_WIDTH_STORAGE_KEY = "gitnote.sidebar-width";
export const RECENT_NOTES_STORAGE_KEY = "gitnote.recent-notes";
export const FOCUS_MODE_STORAGE_KEY = "gitnote.focus-mode";
export const TYPEWRITER_MODE_STORAGE_KEY = "gitnote.typewriter-mode";
export const SIDEBAR_MIN_WIDTH = 200;
export const SIDEBAR_MAX_WIDTH = 480;
export const SIDEBAR_DEFAULT_WIDTH = 248;

/** 解析 localStorage 值；非法值一律回退亮色 */
export function parseTheme(value: string | null): Theme {
  return value === "dark" ? "dark" : value === "system" ? "system" : "light";
}

/** 解析「跟随系统」后的实际明暗值；无 matchMedia 环境一律回退亮色。 */
export function resolveTheme(theme: Theme, systemPrefersDark: boolean): "light" | "dark" {
  return theme === "dark" || (theme === "system" && systemPrefersDark) ? "dark" : "light";
}

/** 解析显示语言；非法值一律回退简体中文。 */
export function parseLocale(value: string | null): Locale {
  return value === "en-US" ? "en-US" : "zh-CN";
}

export function parseNoteTheme(value: string | null): NoteTheme {
  return value === "paper" || value === "midnight" || value === "forest" || value === "solar" || value === "graphite" || value === "inkblue" || value === "warmdark" ? value : "classic";
}

export function parseNoteThemeScope(value: string | null): NoteThemeScope {
  return value === "content" ? "content" : "workspace";
}

export function clampSidebarWidth(width: number): number {
  return Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, Math.round(width)));
}

export function parseSidebarWidth(value: string | null): number {
  const width = Number.parseInt(value ?? "", 10);
  return Number.isFinite(width) ? clampSidebarWidth(width) : SIDEBAR_DEFAULT_WIDTH;
}

/** 探测 localStorage 是否真正可用（Node 26+ 实验性 localStorage 会定义但无法使用） */
export function isLocalStorageAvailable(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    const probe = "__gitnote_ls_probe__";
    localStorage.setItem(probe, "1");
    localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

const localStorageAvailable = isLocalStorageAvailable();

export function readStoredTheme(): Theme {
  if (!localStorageAvailable) return "light";
  return parseTheme(localStorage.getItem(THEME_STORAGE_KEY));
}

export function writeStoredTheme(theme: Theme): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(THEME_STORAGE_KEY, theme);
}

export function readStoredLocale(): Locale {
  if (!localStorageAvailable) return "zh-CN";
  return parseLocale(localStorage.getItem(LOCALE_STORAGE_KEY));
}

export function writeStoredLocale(locale: Locale): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(LOCALE_STORAGE_KEY, locale);
}

export function readStoredNoteTheme(): NoteTheme {
  if (!localStorageAvailable) return "classic";
  return parseNoteTheme(localStorage.getItem(NOTE_THEME_STORAGE_KEY));
}

export function writeStoredNoteTheme(noteTheme: NoteTheme): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(NOTE_THEME_STORAGE_KEY, noteTheme);
}

export function readStoredNoteThemeScope(): NoteThemeScope {
  if (!localStorageAvailable) return "workspace";
  return parseNoteThemeScope(localStorage.getItem(NOTE_THEME_SCOPE_STORAGE_KEY));
}

export function writeStoredNoteThemeScope(scope: NoteThemeScope): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(NOTE_THEME_SCOPE_STORAGE_KEY, scope);
}

export function readStoredSidebarWidth(): number {
  if (!localStorageAvailable) return SIDEBAR_DEFAULT_WIDTH;
  return parseSidebarWidth(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
}

export function writeStoredSidebarWidth(sidebarWidth: number): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clampSidebarWidth(sidebarWidth)));
}

/** 解析本机最近打开记录；未知仓库或非法 JSON 一律回退空列表。 */
export function readStoredRecentNotes(): Record<string, RecentNoteEntry[]> {
  if (!localStorageAvailable) return {};
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_NOTES_STORAGE_KEY) ?? "{}") as unknown;
    if (typeof value !== "object" || value === null) return {};
    return Object.fromEntries(
      Object.entries(value).filter((entry): entry is [string, RecentNoteEntry[]] =>
        Array.isArray(entry[1]) && entry[1].every((entry) =>
          typeof entry?.path === "string" && typeof entry?.openedAt === "number",
        ),
      ),
    );
  } catch {
    return {};
  }
}

export function writeStoredRecentNotes(recentNotes: Record<string, RecentNoteEntry[]>): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(RECENT_NOTES_STORAGE_KEY, JSON.stringify(recentNotes));
}

function readStoredBoolean(key: string): boolean {
  return localStorageAvailable && localStorage.getItem(key) === "true";
}

function writeStoredBoolean(key: string, value: boolean): void {
  if (!localStorageAvailable) return;
  localStorage.setItem(key, String(value));
}

interface UiStateData extends SpaceBrowserState {
  sidebarCollapsed: boolean;
  sidebarWidth: number;
  sidebarTab: SidebarTab;
  focusedTag: string | null;
  recentNotes: Record<string, RecentNoteEntry[]>;
  askAiOpen: boolean;
  /** 全局冲突合并面板（导航轨冲突入口与同步失败横幅共用） */
  conflictDialogOpen: boolean;
  settingsOpen: boolean;
  settingsTab: SettingsTab;
  theme: Theme;
  noteTheme: NoteTheme;
  noteThemeScope: NoteThemeScope;
  locale: Locale;
  /** 专注写作：桌面隐藏导航/目录，移动端收起非必要顶栏控件。 */
  focusMode: boolean;
  /** 打字时把光标行保持在视口垂直居中。 */
  typewriterMode: boolean;
  /** 全局「添加笔记空间」弹窗（侧栏入口、无仓库空态与快速捕捉共用）。 */
  addRepoDialogOpen: boolean;
}

interface UiActions extends SpaceBrowserActions {
  toggleSidebar: () => void;
  setSidebarWidth: (sidebarWidth: number) => void;
  persistSidebarWidth: () => void;
  setSidebarTab: (tab: SidebarTab) => void;
  openTagIndex: (tag: string) => void;
  setFocusedTag: (tag: string | null) => void;
  recordRecentNote: (repoPath: string, path: string) => void;
  clearRecentNotes: (repoPath: string) => void;
  openAskAi: () => void;
  closeAskAi: () => void;
  openConflictDialog: () => void;
  closeConflictDialog: () => void;
  openSettings: (tab?: SettingsTab) => void;
  closeSettings: () => void;
  setSettingsTab: (tab: SettingsTab) => void;
  setTheme: (theme: Theme) => void;
  setNoteTheme: (noteTheme: NoteTheme) => void;
  setNoteThemeScope: (scope: NoteThemeScope) => void;
  setLocale: (locale: Locale) => void;
  setFocusMode: (enabled: boolean) => void;
  toggleFocusMode: () => void;
  setTypewriterMode: (enabled: boolean) => void;
  openAddRepoDialog: () => void;
  closeAddRepoDialog: () => void;
}

interface UiState extends UiStateData, UiActions {}

/** 记录最近打开的笔记：同一路径去重后置顶，每个仓库最多 100 条，并同步落盘 */
function withRecentNote(state: UiState, repoPath: string, path: string): Partial<UiState> {
  const entry: RecentNoteEntry = { path, openedAt: Date.now() };
  const previous = state.recentNotes[repoPath] ?? [];
  const recentNotes = {
    ...state.recentNotes,
    [repoPath]: [entry, ...previous.filter((item) => item.path !== path)].slice(0, 100),
  };
  writeStoredRecentNotes(recentNotes);
  return { recentNotes };
}

/** 清空某个仓库的最近打开记录（只影响本机 UI 偏好） */
function withoutRecentNotes(state: UiState, repoPath: string): Partial<UiState> {
  const recentNotes = Object.fromEntries(
    Object.entries(state.recentNotes).filter(([key]) => key !== repoPath),
  ) as Record<string, RecentNoteEntry[]>;
  writeStoredRecentNotes(recentNotes);
  return { recentNotes };
}

const UI_DEFAULTS: UiStateData = {
  sidebarCollapsed: false,
  sidebarWidth: readStoredSidebarWidth(),
  sidebarTab: "tree",
  focusedTag: null,
  recentNotes: readStoredRecentNotes(),
  askAiOpen: false,
  conflictDialogOpen: false,
  settingsOpen: false,
  settingsTab: "repositories",
  theme: readStoredTheme(),
  noteTheme: readStoredNoteTheme(),
  noteThemeScope: readStoredNoteThemeScope(),
  locale: readStoredLocale(),
  focusMode: readStoredBoolean(FOCUS_MODE_STORAGE_KEY),
  typewriterMode: readStoredBoolean(TYPEWRITER_MODE_STORAGE_KEY),
  browsingSpaceId: null,
  browsingFilePath: null,
  spaceExpandedDirs: {},
  addRepoDialogOpen: false,
};

function createUiActions(set: StoreApi<UiState>["setState"]): UiActions {
  return {
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  setSidebarWidth: (sidebarWidth) => set({ sidebarWidth: clampSidebarWidth(sidebarWidth) }),
  persistSidebarWidth: () => set((state) => {
    writeStoredSidebarWidth(state.sidebarWidth);
    return {};
  }),
  setSidebarTab: (sidebarTab) => set(sidebarTab === "tree"
    ? { sidebarTab }
    : { sidebarTab, browsingSpaceId: null, browsingFilePath: null }),
  openTagIndex: (tag) => set({ sidebarTab: "tags", focusedTag: tag, browsingSpaceId: null, browsingFilePath: null }),
  setFocusedTag: (focusedTag) => set({ focusedTag }),
  recordRecentNote: (repoPath, path) => set((state) => withRecentNote(state, repoPath, path)),
  clearRecentNotes: (repoPath) => set((state) => withoutRecentNotes(state, repoPath)),
  openAskAi: () => set({ askAiOpen: true }),
  closeAskAi: () => set({ askAiOpen: false }),
  openConflictDialog: () => set({ conflictDialogOpen: true }),
  closeConflictDialog: () => set({ conflictDialogOpen: false }),
  openSettings: (tab) => set((s) => ({ settingsOpen: true, settingsTab: tab ?? s.settingsTab })),
  closeSettings: () => set({ settingsOpen: false }),
  setSettingsTab: (settingsTab) => set({ settingsTab }),
  setTheme: (theme) => {
    writeStoredTheme(theme);
    set({ theme });
  },
  setNoteTheme: (noteTheme) => {
    writeStoredNoteTheme(noteTheme);
    set({ noteTheme });
  },
  setNoteThemeScope: (noteThemeScope) => {
    writeStoredNoteThemeScope(noteThemeScope);
    set({ noteThemeScope });
  },
  setLocale: (locale) => {
    writeStoredLocale(locale);
    set({ locale });
  },
  setFocusMode: (focusMode) => {
    writeStoredBoolean(FOCUS_MODE_STORAGE_KEY, focusMode);
    set({ focusMode });
  },
  toggleFocusMode: () => set((state) => {
    const focusMode = !state.focusMode;
    writeStoredBoolean(FOCUS_MODE_STORAGE_KEY, focusMode);
    return { focusMode };
  }),
  setTypewriterMode: (typewriterMode) => {
    writeStoredBoolean(TYPEWRITER_MODE_STORAGE_KEY, typewriterMode);
    set({ typewriterMode });
  },
  ...createSpaceBrowserActions(set),
  openAddRepoDialog: () => set({ addRepoDialogOpen: true }),
  closeAddRepoDialog: () => set({ addRepoDialogOpen: false }),
  };
}

export const useUiStore = create<UiState>((set) => ({
  ...UI_DEFAULTS,
  ...createUiActions(set),
}));
