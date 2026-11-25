// Builds the list of files/commit message for a GitHub upload. Pure (no `vscode`), unit-tested.

export type IncludeItem = "source" | "tests" | "readme";
export type OnExisting = "overwrite" | "skip" | "rename";

export interface ProblemInfo {
  id: number;
  title?: string;
  /** foo language value, e.g. "cpp" */
  lang: string;
  langLabel: string;
  /** e.g. "main.cpp" */
  sourceName: string;
  source: string;
  tests: { name: string; content: string }[];
  workbook?: string;
  /** 1-based position in `workbook` */
  index?: number;
  result: string;
  date: Date;
}

export interface UploadOptions {
  directoryTemplate: string;
  commitMessageTemplate: string;
  readmeTemplate: string;
  include: IncludeItem[];
}

export interface PlannedFile {
  path: string;
  content: string;
  /** Source files can be renamed under onExisting = "rename"; others are always overwritten. */
  kind: IncludeItem;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatStamp(d: Date): string {
  return `${formatDate(d)}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

/** Makes a string safe as one path segment on every OS and on GitHub. */
export function sanitizeSegment(s: string): string {
  return s
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+$/, "_")
    .replace(/[. ]+$/, "");
}

export function templateVars(p: ProblemInfo): Record<string, string> {
  const ext = p.sourceName.includes(".") ? p.sourceName.slice(p.sourceName.lastIndexOf(".") + 1) : "";
  return {
    id: String(p.id),
    title: p.title ?? String(p.id),
    lang: p.lang,
    langLabel: p.langLabel,
    ext,
    source: p.sourceName,
    workbook: p.workbook ?? "",
    index: p.index === undefined ? "" : String(p.index),
    index3: p.index === undefined ? "" : String(p.index).padStart(3, "0"),
    url: `https://www.acmicpc.net/problem/${p.id}`,
    result: p.result,
    date: formatDate(p.date),
  };
}

/** Replaces `{name}`; unknown names are left as-is so typos are visible. */
export function render(template: string, vars: Record<string, string>, sanitize = false): string {
  return template.replace(/\{(\w+)\}/g, (m, name: string) =>
    name in vars ? (sanitize ? sanitizeSegment(vars[name]) : vars[name]) : m,
  );
}

/** Renders a directory template; empty segments (e.g. no workbook) are dropped. */
export function renderDirectory(template: string, vars: Record<string, string>): string {
  return template
    .split("/")
    .map((seg) => sanitizeSegment(render(seg, vars, true)))
    .filter(Boolean)
    .join("/");
}

export function planUpload(p: ProblemInfo, o: UploadOptions): { files: PlannedFile[]; message: string; directory: string } {
  const vars = templateVars(p);
  const directory = renderDirectory(o.directoryTemplate, vars);
  const at = (name: string) => (directory ? `${directory}/${name}` : name);
  const files: PlannedFile[] = [];
  if (o.include.includes("source")) {
    files.push({ path: at(p.sourceName), content: p.source, kind: "source" });
  }
  if (o.include.includes("tests")) {
    for (const t of p.tests) {
      files.push({ path: at(`tests/${t.name}`), content: t.content, kind: "tests" });
    }
  }
  if (o.include.includes("readme")) {
    const readme = render(o.readmeTemplate.replace(/\\n/g, "\n"), vars);
    files.push({ path: at("README.md"), content: readme.endsWith("\n") ? readme : `${readme}\n`, kind: "readme" });
  }
  return { files, message: render(o.commitMessageTemplate, vars), directory };
}

/** `main.cpp` -> `main_2026-11-26_153000.cpp` */
export function renamedPath(path: string, date: Date): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  const stamp = formatStamp(date);
  return dot > slash ? `${path.slice(0, dot)}_${stamp}${path.slice(dot)}` : `${path}_${stamp}`;
}

const INDEX_START = "<!-- foo-vscode:index:start -->";
const INDEX_END = "<!-- foo-vscode:index:end -->";

/**
 * Adds or replaces this problem's row in a table between marker comments in the root README.
 * Rows are kept sorted by problem number.
 */
export function updateIndex(readme: string | undefined, p: ProblemInfo, directory: string): string {
  const vars = templateVars(p);
  const link = directory ? `[${vars.source}](${encodeURI(directory)}/${encodeURI(vars.source)})` : vars.source;
  const row = `| [${p.id}](${vars.url}) | ${vars.title.replace(/\|/g, "\\|")} | ${vars.langLabel} | ${link} | ${vars.result} | ${vars.date} |`;
  const header = "| # | Title | Language | Solution | Result | Date |\n| --- | --- | --- | --- | --- | --- |";

  let text = readme ?? "# Baekjoon solutions\n";
  let start = text.indexOf(INDEX_START);
  let end = text.indexOf(INDEX_END);
  if (start < 0 || end < start) {
    text = `${text.replace(/\s*$/, "")}\n\n${INDEX_START}\n${header}\n${INDEX_END}\n`;
    start = text.indexOf(INDEX_START);
    end = text.indexOf(INDEX_END);
  }
  const body = text.slice(start + INDEX_START.length, end);
  const rows = body
    .split("\n")
    .filter((l) => /^\| \[\d+\]/.test(l) && !l.startsWith(`| [${p.id}](`));
  rows.push(row);
  const num = (l: string) => Number(/^\| \[(\d+)\]/.exec(l)![1]);
  rows.sort((a, b) => num(a) - num(b));
  return `${text.slice(0, start)}${INDEX_START}\n${header}\n${rows.join("\n")}\n${INDEX_END}${text.slice(end + INDEX_END.length)}`;
}
