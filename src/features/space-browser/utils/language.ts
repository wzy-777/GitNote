/** 文件路径 → lowlight/highlight.js 语言 id（仅覆盖 common 语言集）；未知类型返回 null。 */
const EXTENSION_LANGUAGE: Record<string, string> = {
  md: "markdown", markdown: "markdown", mdx: "markdown",
  ts: "typescript", mts: "typescript", cts: "typescript", tsx: "typescript",
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "javascript",
  json: "json", jsonc: "json", json5: "json",
  yml: "yaml", yaml: "yaml",
  toml: "ini", ini: "ini", conf: "ini", cfg: "ini", properties: "ini", env: "ini",
  xml: "xml", html: "xml", htm: "xml", xhtml: "xml", svg: "xml", vue: "xml", svelte: "xml",
  css: "css", scss: "scss", less: "less",
  rs: "rust", go: "go", py: "python", pyw: "python", rb: "ruby", java: "java",
  kt: "kotlin", kts: "kotlin", swift: "swift", c: "c", h: "c", cc: "cpp", cpp: "cpp",
  cxx: "cpp", hpp: "cpp", hh: "cpp", cs: "csharp", php: "php",
  sh: "bash", bash: "bash", zsh: "bash", fish: "bash",
  sql: "sql", graphql: "graphql", gql: "graphql", lua: "lua", r: "r",
  pl: "perl", pm: "perl", diff: "diff", patch: "diff", vb: "vbnet", wasm: "wasm",
  arduino: "arduino", ino: "arduino",
};

const FILENAME_LANGUAGE: Record<string, string> = {
  makefile: "makefile",
  gnumakefile: "makefile",
  mk: "makefile",
  ".editorconfig": "ini",
  ".env": "ini",
};

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1) : "";
}

/** 根据文件路径选择语法高亮语言；纯文本与未知类型返回 null（纯文本渲染）。 */
export function languageForPath(path: string): string | null {
  const normalized = path.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  const name = (index >= 0 ? normalized.slice(index + 1) : normalized).toLowerCase();
  return FILENAME_LANGUAGE[name] ?? EXTENSION_LANGUAGE[extensionOf(name)] ?? null;
}
