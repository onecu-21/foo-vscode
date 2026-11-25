// Output comparison and sample extraction. Pure (no `vscode`), unit-tested.

export type CompareMode = "lenient" | "exact" | "tokens" | "float";

export interface CompareResult {
  ok: boolean;
  /** 1-based line (lenient/exact) or token (tokens/float) of the first difference. */
  at?: number;
  expected?: string;
  actual?: string;
}

const normalizeNewlines = (s: string) => s.replace(/\r\n?/g, "\n");

/** BOJ-style: ignore trailing spaces on each line and trailing blank lines. */
function lenientLines(s: string): string[] {
  const lines = normalizeNewlines(s)
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/, ""));
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines;
}

function compareSeq(expected: string[], actual: string[], eq: (a: string, b: string) => boolean): CompareResult {
  const n = Math.max(expected.length, actual.length);
  for (let i = 0; i < n; i++) {
    const e = expected[i];
    const a = actual[i];
    if (e === undefined || a === undefined || !eq(e, a)) {
      return { ok: false, at: i + 1, expected: e ?? "<EOF>", actual: a ?? "<EOF>" };
    }
  }
  return { ok: true };
}

function floatEqual(e: string, a: string, tolerance: number): boolean {
  if (e === a) {
    return true;
  }
  const x = Number(e);
  const y = Number(a);
  if (!Number.isFinite(x) || !Number.isFinite(y) || e.trim() === "" || a.trim() === "") {
    return false;
  }
  const diff = Math.abs(x - y);
  return diff <= tolerance || diff <= tolerance * Math.abs(x);
}

export function compareOutput(
  expected: string,
  actual: string,
  mode: CompareMode = "lenient",
  tolerance = 1e-6,
): CompareResult {
  switch (mode) {
    case "exact":
      return compareSeq(normalizeNewlines(expected).split("\n"), normalizeNewlines(actual).split("\n"), (a, b) => a === b);
    case "tokens":
    case "float": {
      const tok = (s: string) => s.split(/\s+/).filter(Boolean);
      const eq = mode === "float" ? (e: string, a: string) => floatEqual(e, a, tolerance) : (e: string, a: string) => e === a;
      return compareSeq(tok(expected), tok(actual), eq);
    }
    default:
      return compareSeq(lenientLines(expected), lenientLines(actual), (a, b) => a === b);
  }
}

export interface Sample {
  input: string;
  output: string;
}

export interface ProblemPage {
  title?: string;
  samples: Sample[];
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[body.toLowerCase()] ?? m;
  });
}

const stripTags = (s: string) => s.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "");

/**
 * Reads the title and samples from a BOJ problem page the user saved in their browser.
 * Never fetches anything: BOJ prohibits scraping.
 */
export function parseProblemPage(html: string): ProblemPage {
  const pre = (kind: "input" | "output") => {
    const found = new Map<number, string>();
    const re = new RegExp(`<pre[^>]*\\bid=["']sample-${kind}-(\\d+)["'][^>]*>([\\s\\S]*?)</pre>`, "gi");
    for (const m of html.matchAll(re)) {
      found.set(Number(m[1]), decodeEntities(stripTags(m[2])));
    }
    return found;
  };
  const inputs = pre("input");
  const outputs = pre("output");
  const samples = [...inputs.keys()]
    .sort((a, b) => a - b)
    .filter((n) => outputs.has(n))
    .map((n) => ({ input: inputs.get(n)!, output: outputs.get(n)! }));

  const titleMatch = /<[^>]*\bid=["']problem_title["'][^>]*>([\s\S]*?)<\//i.exec(html);
  const title = titleMatch ? decodeEntities(stripTags(titleMatch[1])).trim() || undefined : undefined;
  return { title, samples };
}
