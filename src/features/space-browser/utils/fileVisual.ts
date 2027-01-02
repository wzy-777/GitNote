/** VS Code 风格文件图标分类：只产出纯数据，组件负责映射到 lucide 图标与主题色 token。 */
export type FileVisualCategory =
  | "markdown"
  | "text"
  | "code"
  | "web"
  | "style"
  | "data"
  | "config"
  | "image"
  | "audio"
  | "video"
  | "archive"
  | "pdf"
  | "spreadsheet"
  | "document"
  | "slides"
  | "binary"
  | "secret"
  | "unknown";

export type FileTone = "accent" | "warning" | "success" | "danger" | "secondary" | "tertiary";

export interface FileVisual {
  category: FileVisualCategory;
  tone: FileTone;
}

const EXTENSION_CATEGORY: Record<string, FileVisualCategory> = {
  md: "markdown", markdown: "markdown", mdx: "markdown",
  txt: "text", text: "text", log: "text",
  ts: "code", tsx: "code", mts: "code", cts: "code",
  js: "code", jsx: "code", mjs: "code", cjs: "code",
  rs: "code", go: "code", py: "code", pyw: "code", rb: "code", java: "code",
  kt: "code", kts: "code", swift: "code", c: "code", h: "code", cc: "code",
  cpp: "code", cxx: "code", hpp: "code", hh: "code", cs: "code", php: "code",
  lua: "code", r: "code", pl: "code", pm: "code", dart: "code", sql: "code",
  sh: "code", bash: "code", zsh: "code", fish: "code", ps1: "code", bat: "code", cmd: "code",
  html: "web", htm: "web", xhtml: "web", xml: "web", svg: "web", vue: "web", svelte: "web",
  css: "style", scss: "style", less: "style",
  json: "data", jsonc: "data", json5: "data", yaml: "data", yml: "data", toml: "data",
  csv: "data", tsv: "data", graphql: "data", gql: "data", proto: "data",
  ini: "config", conf: "config", cfg: "config", properties: "config", env: "config",
  lock: "config", mk: "config", gradle: "config", groovy: "config", nix: "config",
  tf: "config", hcl: "config", diff: "config", patch: "config",
  png: "image", jpg: "image", jpeg: "image", gif: "image", webp: "image", bmp: "image",
  ico: "image", avif: "image", tif: "image", tiff: "image", heic: "image", psd: "image",
  mp3: "audio", wav: "audio", flac: "audio", ogg: "audio", m4a: "audio", aac: "audio", wma: "audio",
  mp4: "video", mov: "video", avi: "video", mkv: "video", webm: "video", wmv: "video",
  flv: "video", m4v: "video",
  zip: "archive", tar: "archive", gz: "archive", tgz: "archive", bz2: "archive",
  xz: "archive", rar: "archive", "7z": "archive", zst: "archive",
  pdf: "pdf",
  xls: "spreadsheet", xlsx: "spreadsheet", xlsm: "spreadsheet", ods: "spreadsheet", numbers: "spreadsheet",
  doc: "document", docx: "document", odt: "document", rtf: "document", pages: "document",
  ppt: "slides", pptx: "slides", odp: "slides", key: "slides",
  exe: "binary", dll: "binary", so: "binary", dylib: "binary", bin: "binary", o: "binary",
  a: "binary", obj: "binary", lib: "binary", wasm: "binary", class: "binary", jar: "binary",
  apk: "binary", dmg: "binary", msi: "binary", iso: "binary", img: "binary",
  pem: "secret", cer: "secret", crt: "secret", p12: "secret", pfx: "secret", pub: "secret", gpg: "secret",
};

const FILENAME_CATEGORY: Record<string, FileVisualCategory> = {
  makefile: "config",
  gnumakefile: "config",
  dockerfile: "config",
  containerfile: "config",
  ".gitignore": "config",
  ".gitattributes": "config",
  ".gitmodules": "config",
  ".dockerignore": "config",
  ".editorconfig": "config",
  ".npmrc": "config",
  ".nvmrc": "config",
  ".prettierrc": "config",
  ".eslintrc": "config",
  ".babelrc": "config",
  license: "text",
  licence: "text",
  readme: "text",
  changelog: "text",
  gemfile: "config",
  rakefile: "config",
  procfile: "config",
};

const CATEGORY_TONE: Record<FileVisualCategory, FileTone> = {
  markdown: "accent",
  text: "secondary",
  code: "accent",
  web: "warning",
  style: "accent",
  data: "warning",
  config: "secondary",
  image: "success",
  audio: "success",
  video: "success",
  archive: "warning",
  pdf: "danger",
  spreadsheet: "success",
  document: "accent",
  slides: "warning",
  binary: "tertiary",
  secret: "warning",
  unknown: "tertiary",
};

/** 取文件名（同时兼容 `/` 与 `\` 分隔的路径）。 */
export function baseNameOf(path: string): string {
  const normalized = path.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  return index >= 0 ? normalized.slice(index + 1) : normalized;
}

function extensionOf(name: string): string {
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  // 以点开头的隐藏文件（.gitignore / .env）不把整个名字当扩展名。
  return dot > 0 ? lower.slice(dot + 1) : "";
}

/** 按文件名推断图标分类与主题色；只依赖文件名，不读盘。 */
export function fileVisualFor(path: string): FileVisual {
  const name = baseNameOf(path).toLowerCase();
  if (name.startsWith(".env")) return { category: "config", tone: CATEGORY_TONE.config };
  if (name.startsWith("dockerfile")) return { category: "config", tone: CATEGORY_TONE.config };
  const byName = FILENAME_CATEGORY[name];
  if (byName) return { category: byName, tone: CATEGORY_TONE[byName] };
  const byExtension = EXTENSION_CATEGORY[extensionOf(name)];
  if (byExtension) return { category: byExtension, tone: CATEGORY_TONE[byExtension] };
  return { category: "unknown", tone: CATEGORY_TONE.unknown };
}
