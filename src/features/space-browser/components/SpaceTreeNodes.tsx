import type { ReactNode } from "react";
import { ChevronRight, RefreshCw } from "lucide-react";
import { messageOf } from "@/api";
import type { SpaceEntry } from "@/api/types";
import { useSpaceEntriesQuery } from "@/queries/space.queries";
import { useTranslation } from "@/i18n";
import { SpaceFileIcon, SpaceFolderIcon } from "./SpaceFileIcon";

interface TreeProps {
  entries: SpaceEntry[];
  spaceId: string;
  depth: number;
  expanded: Set<string>;
  activeFilePath: string | null;
  onToggle: (path: string) => void;
  onSelectFile: (entry: SpaceEntry) => void;
}

const ROW_CLASS =
  "flex min-h-[22px] w-full min-w-0 items-center gap-1 px-1 py-0.5 text-left text-[13px] leading-5 transition-colors max-md:min-h-11";
const INDENT_STEP = 12;

function indentOf(depth: number): number {
  return depth * INDENT_STEP + 8;
}

type NodeProps = Omit<TreeProps, "entries">;

/** VS Code 风格递归文件树：目录按需读取子项，文件点击打开只读视图。 */
export function SpaceTreeNodes(props: TreeProps) {
  return (
    <ul role="group" className="min-w-0">
      {props.entries.map((entry) =>
        entry.kind === "dir" ? (
          <DirItem key={entry.path} entry={entry} {...props} />
        ) : (
          <FileItem key={entry.path} entry={entry} {...props} />
        ),
      )}
    </ul>
  );
}

function DirItem({ entry, spaceId, depth, expanded, activeFilePath, onToggle, onSelectFile }: NodeProps & { entry: SpaceEntry }) {
  const isOpen = expanded.has(entry.path);
  return (
    <li>
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => onToggle(entry.path)}
        className={`${ROW_CLASS} text-text-primary hover:bg-bg-tertiary`}
        style={{ paddingLeft: `${indentOf(depth)}px` }}
      >
        <ChevronRight
          size={14}
          strokeWidth={1.8}
          className={`shrink-0 text-text-tertiary transition-transform duration-100 ${isOpen ? "rotate-90" : ""}`}
          aria-hidden="true"
        />
        <SpaceFolderIcon open={isOpen} />
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      </button>
      {isOpen ? (
        <DirChildren
          spaceId={spaceId}
          path={entry.path}
          depth={depth + 1}
          expanded={expanded}
          activeFilePath={activeFilePath}
          onToggle={onToggle}
          onSelectFile={onSelectFile}
        />
      ) : null}
    </li>
  );
}

function DirChildren({
  spaceId,
  path,
  depth,
  expanded,
  activeFilePath,
  onToggle,
  onSelectFile,
}: NodeProps & { path: string }) {
  const { t } = useTranslation();
  const query = useSpaceEntriesQuery(spaceId, path);
  if (query.isLoading) return <TreeHint depth={depth}>{t("spaces.loadingEntries")}</TreeHint>;
  if (query.error) {
    return (
      <TreeHint depth={depth} tone="danger">
        <span>{t("spaces.entriesFailed", { message: messageOf(query.error) })}</span>
        <button
          type="button"
          onClick={() => void query.refetch()}
          className="ml-1 inline-flex items-center gap-0.5 text-accent hover:underline"
        >
          <RefreshCw size={11} aria-hidden="true" />
          {t("common.retry")}
        </button>
      </TreeHint>
    );
  }
  if (!query.data || query.data.length === 0) return <TreeHint depth={depth}>{t("spaces.emptyDir")}</TreeHint>;
  return (
    <SpaceTreeNodes
      entries={query.data}
      spaceId={spaceId}
      depth={depth}
      expanded={expanded}
      activeFilePath={activeFilePath}
      onToggle={onToggle}
      onSelectFile={onSelectFile}
    />
  );
}

function FileItem({ entry, depth, activeFilePath, onSelectFile }: NodeProps & { entry: SpaceEntry }) {
  const active = activeFilePath === entry.path;
  return (
    <li>
      <button
        type="button"
        aria-current={active ? "true" : undefined}
        title={entry.path}
        onClick={() => onSelectFile(entry)}
        className={`${ROW_CLASS} ${active ? "bg-accent-soft text-text-primary" : "text-text-primary hover:bg-bg-tertiary"}`}
        style={{ paddingLeft: `${indentOf(depth) + 18}px` }}
      >
        <SpaceFileIcon name={entry.name} />
        <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      </button>
    </li>
  );
}

function TreeHint({ depth, tone = "muted", children }: { depth: number; tone?: "muted" | "danger"; children: ReactNode }) {
  const color = tone === "danger" ? "text-danger" : "text-text-tertiary";
  return (
    <div className={`py-1 pr-2 text-[11px] leading-4 ${color}`} style={{ paddingLeft: `${indentOf(depth) + 18}px` }}>
      {children}
    </div>
  );
}
