// Read-only view of foo's config.toml / state.toml. No `vscode` import here so it
// can be unit-tested with plain `node --test`. All writes go through the foo CLI.
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { parse } from "smol-toml";

export interface FooConfig {
  language: string;
  workspace: string;
  /** Absent means auto-detect. */
  compiler?: string;
  /** VS Code executable; absent means auto-detect. */
  code?: string;
}

export interface Collection {
  url: string;
  title: string;
  problems: number[];
  /** 0-based */
  position: number;
}

export interface FooState {
  activeUrl: string | undefined;
  collections: Collection[];
}

/** Mirrors foo's store.rs lookup order. */
export function configDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  home: string = os.homedir(),
): string {
  if (env.FOO_CONFIG_DIR) {
    return env.FOO_CONFIG_DIR;
  }
  if (platform === "win32") {
    return path.join(env.APPDATA ?? path.join(home, "AppData", "Roaming"), "foo");
  }
  if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", "foo");
  }
  return path.join(env.XDG_CONFIG_HOME || path.join(home, ".config"), "foo");
}

export function parseConfig(text: string): FooConfig {
  const raw = parse(text) as Record<string, unknown>;
  return {
    language: String(raw.language ?? ""),
    workspace: String(raw.workspace ?? ""),
    ...(typeof raw.compiler === "string" ? { compiler: raw.compiler } : {}),
    ...(typeof raw.code === "string" ? { code: raw.code } : {}),
  };
}

export function parseState(text: string): FooState {
  const raw = parse(text) as Record<string, unknown>;
  const collections = Array.isArray(raw.collections) ? raw.collections : [];
  return {
    activeUrl: typeof raw.active_url === "string" ? raw.active_url : undefined,
    collections: collections.map((c: Record<string, unknown>) => ({
      url: String(c.url),
      title: String(c.title),
      problems: (c.problems as unknown[]).map(Number),
      position: Number(c.position ?? 0),
    })),
  };
}

async function readOptional(file: string): Promise<string | undefined> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") {
      return undefined;
    }
    throw e;
  }
}

export async function loadConfig(dir = configDir()): Promise<FooConfig | undefined> {
  const text = await readOptional(path.join(dir, "config.toml"));
  return text === undefined ? undefined : parseConfig(text);
}

export async function loadState(dir = configDir()): Promise<FooState> {
  const text = await readOptional(path.join(dir, "state.toml"));
  return text === undefined ? { activeUrl: undefined, collections: [] } : parseState(text);
}

export function activeCollection(state: FooState): Collection | undefined {
  return state.collections.find((c) => c.url === state.activeUrl);
}

export function currentProblem(state: FooState): number | undefined {
  const c = activeCollection(state);
  return c?.problems[c.position];
}

export function problemUrl(id: number): string {
  return `https://www.acmicpc.net/problem/${id}`;
}

export function problemDir(config: FooConfig, id: number): string {
  return path.join(config.workspace, String(id));
}

/** The language a problem was created with (`.foo-language`), else the default. */
export async function problemLanguage(config: FooConfig, id: number): Promise<string> {
  const text = await readOptional(path.join(problemDir(config, id), ".foo-language"));
  return text?.trim() || config.language;
}

export const LANGUAGE_LABELS: Record<string, string> = {
  c: "C",
  cpp: "C++",
  python: "Python",
  pypy: "PyPy",
  rust: "Rust",
  java: "Java",
  go: "Go",
  javascript: "JavaScript",
  kotlin: "Kotlin",
  csharp: "C#",
  cobol: "COBOL",
  ruby: "Ruby",
  swift: "Swift",
  brainfuck: "Brainfuck",
  aheui: "Aheui",
};

export function languageLabel(lang: string): string {
  return LANGUAGE_LABELS[lang] ?? lang;
}

/** Mirrors `Language::source_name` in foo's language.rs. */
const SOURCE_NAMES: Record<string, string> = {
  c: "main.c",
  cpp: "main.cpp",
  python: "main.py",
  pypy: "main.py",
  rust: "main.rs",
  java: "Main.java",
  go: "main.go",
  javascript: "main.js",
  kotlin: "Main.kt",
  csharp: "main.cs",
  cobol: "main.cob",
  ruby: "main.rb",
  swift: "main.swift",
  brainfuck: "main.bf",
  aheui: "main.aheui",
};

export function sourceName(lang: string): string | undefined {
  return SOURCE_NAMES[lang];
}

/** Problem id of a folder directly under the workspace, e.g. `<workspace>/1000`. */
export function problemIdFromDir(config: FooConfig, dir: string): number | undefined {
  const rel = path.relative(config.workspace, dir);
  return /^\d+$/.test(rel) ? Number(rel) : undefined;
}
