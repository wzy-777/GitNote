/** 标签语法共享规则（与 Rust wiki_service::extract_tags 对齐）。 */

const LETTER = /\p{L}/u;
const TAG_CHAR = /[\p{L}\p{N}_\-/]/u;
const BOUNDARY = /[\s，。、；：！？（）【】《》“”‘’「」『』…—([{>"']/u;

export function isTagChar(ch: string): boolean {
  return TAG_CHAR.test(ch);
}

export function isTagBoundary(ch: string | undefined): boolean {
  return ch === undefined || BOUNDARY.test(ch);
}

export function normalizeTagValue(value: string): string {
  return value.trim().replace(/^#+/, "").trim().toLocaleLowerCase();
}

/** 把 frontmatter 之后的 Markdown 中不可参与标签识别的区间替换为空格（保持长度）。 */
export function maskMarkdownForTags(markdown: string): string {
  const lines = markdown.split("\n");
  const out: string[] = [];
  let fence: { char: string; len: number } | null = null;
  for (const raw of lines) {
    const line = raw.replace(/\r$/, "");
    const trimmedStart = line.trimStart();
    const marker = trimmedStart.match(/^(`{3,}|~{3,})/);
    if (marker) {
      const run = marker[1] ?? "```";
      const char = run[0] ?? "`";
      if (!fence) fence = { char, len: run.length };
      else if (fence.char === char && run.length >= fence.len) fence = null;
      out.push(" ".repeat(raw.length));
      continue;
    }
    if (fence || line.startsWith("    ") || line.startsWith("\t")) {
      out.push(" ".repeat(raw.length));
      continue;
    }
    out.push(maskInline(line));
  }
  return out.join("\n");
}

function maskInline(line: string): string {
  let masked = line;
  masked = maskRegex(masked, /!?\[[^\]]*\]\([^)]*\)/g);
  masked = maskRegex(masked, /!?\[[^\]]*\]\[[^\]]*\]/g);
  masked = maskRegex(masked, /https?:\/\/[^\s<>"'`）】]+/g);
  masked = maskRegex(masked, /<[a-zA-Z][a-zA-Z0-9+.-]*:[^>\s]+>/g);
  return maskCodeSpans(masked);
}

function maskRegex(value: string, regex: RegExp): string {
  return value.replace(regex, (match) => " ".repeat(match.length));
}

function maskCodeSpans(value: string): string {
  let result = "";
  let i = 0;
  while (i < value.length) {
    if (value[i] !== "`") {
      result += value[i];
      i += 1;
      continue;
    }
    let run = 0;
    while (value[i + run] === "`") run += 1;
    let j = i + run;
    let close = -1;
    while (j < value.length) {
      if (value[j] === "`") {
        let closeRun = 0;
        while (value[j + closeRun] === "`") closeRun += 1;
        if (closeRun === run) {
          close = j;
          break;
        }
        j += closeRun;
      } else {
        j += 1;
      }
    }
    if (close >= 0) {
      const end = close + run;
      result += " ".repeat(end - i);
      i = end;
    } else {
      result += "`".repeat(run);
      i += run;
    }
  }
  return result;
}

function charAt(text: string, index: number): string {
  return String.fromCodePoint(text.codePointAt(index) ?? 0);
}

/** 判断 index 处是否是一个合法起始的 #标签（前一位须为边界）。 */
function isTagStart(text: string, index: number): boolean {
  if (text[index] !== "#") return false;
  const prev = index > 0 ? charAt(text, index - 1) : undefined;
  return isTagBoundary(prev);
}

/** 从 start 起读取连续标签字符，返回正文与结束位置。 */
function readTagBody(text: string, start: number): { body: string; end: number } {
  let index = start;
  let body = "";
  while (index < text.length) {
    const next = charAt(text, index);
    if (!isTagChar(next)) break;
    body += next;
    index += next.length;
  }
  return { body, end: index };
}

/** 扫描可见文本中的 #tag（已掩码的内容不参与）。 */
export function extractInlineTagValues(masked: string): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  let i = 0;
  while (i < masked.length) {
    if (!isTagStart(masked, i)) {
      i += charAt(masked, i).length;
      continue;
    }
    const { body, end } = readTagBody(masked, i + 1);
    if (body.length > 0 && LETTER.test(body)) {
      const tag = body.toLocaleLowerCase();
      if (!seen.has(tag)) {
        seen.add(tag);
        tags.push(tag);
      }
      i = end;
      continue;
    }
    i += 1;
  }
  return tags;
}

/** 替换可见文本中的 #from 标签（保留边界），用于 legacy 标签重命名。 */
export function replaceInlineTag(value: string, from: string, to: string): { value: string; count: number } {
  const masked = maskMarkdownForTags(value);
  const out: string[] = [];
  let cursor = 0;
  let count = 0;
  let i = 0;
  const target = from.toLocaleLowerCase();
  while (i < masked.length) {
    if (!isTagStart(masked, i)) {
      i += charAt(masked, i).length;
      continue;
    }
    const { body, end } = readTagBody(masked, i + 1);
    if (body.toLocaleLowerCase() === target) {
      out.push(value.slice(cursor, i), to ? `#${to}` : "");
      cursor = end;
      count += 1;
    }
    i = Math.max(end, i + 1);
  }
  if (count === 0) return { value, count: 0 };
  out.push(value.slice(cursor));
  return { value: out.join(""), count };
}
