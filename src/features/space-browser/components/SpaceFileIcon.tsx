import {
  Binary,
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileCog,
  FileImage,
  FileJson,
  FileKey,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Folder,
  FolderOpen,
  type LucideIcon,
} from "lucide-react";
import { fileVisualFor, type FileTone, type FileVisualCategory } from "../utils/fileVisual";

const CATEGORY_ICON: Record<FileVisualCategory, LucideIcon> = {
  markdown: FileText,
  text: FileText,
  code: FileCode,
  web: FileCode,
  style: FileType,
  data: FileJson,
  config: FileCog,
  image: FileImage,
  audio: FileAudio,
  video: FileVideo,
  archive: FileArchive,
  pdf: FileText,
  spreadsheet: FileSpreadsheet,
  document: FileText,
  slides: FileType,
  binary: Binary,
  secret: FileKey,
  unknown: File,
};

const TONE_CLASS: Record<FileTone, string> = {
  accent: "text-accent",
  warning: "text-warning",
  success: "text-success",
  danger: "text-danger",
  secondary: "text-text-secondary",
  tertiary: "text-text-tertiary",
};

interface FileCategoryIconProps {
  category: FileVisualCategory;
  tone: FileTone;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

/** 按分类渲染文件图标；颜色只取工作区 / 阅读主题 token。 */
export function FileCategoryIcon({ category, tone, size = 15, strokeWidth = 1.7, className = "" }: FileCategoryIconProps) {
  const Icon = CATEGORY_ICON[category];
  return <Icon size={size} strokeWidth={strokeWidth} className={`shrink-0 ${TONE_CLASS[tone]} ${className}`} aria-hidden="true" />;
}

/** VS Code 风格文件类型图标：按文件名映射图标与色系。 */
export function SpaceFileIcon({ name, size = 15, className = "" }: { name: string; size?: number; className?: string }) {
  const visual = fileVisualFor(name);
  return <FileCategoryIcon category={visual.category} tone={visual.tone} size={size} className={className} />;
}

/** VS Code 风格文件夹图标（展开 / 收起）。 */
export function SpaceFolderIcon({ open, size = 15, className = "" }: { open: boolean; size?: number; className?: string }) {
  const Icon = open ? FolderOpen : Folder;
  return <Icon size={size} strokeWidth={1.7} className={`shrink-0 text-text-tertiary ${className}`} aria-hidden="true" />;
}
