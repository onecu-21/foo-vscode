// Turns the settings form into foo CLI input. Pure (no `vscode`), unit-tested.

export interface ConfigValues {
  language: string;
  workspace: string;
  /** "" means auto-detect */
  compiler: string;
  /** "" means auto-detect */
  code: string;
}

/**
 * `foo config` flags for what changed. foo drops the compiler override when the
 * language changes, so a compiler typed for the new language is always passed.
 * An empty result means there is nothing to save.
 */
export function configArgs(before: ConfigValues, after: ConfigValues): string[] {
  const args: string[] = [];
  const languageChanged = after.language !== before.language;
  if (languageChanged) {
    args.push(`--language=${after.language}`);
  }
  if (after.compiler) {
    if (languageChanged || after.compiler !== before.compiler) {
      args.push(`--compiler=${after.compiler}`);
    }
  } else if (before.compiler) {
    args.push("--reset-compiler");
  }
  if (after.code !== before.code) {
    args.push(after.code ? `--code=${after.code}` : "--reset-code");
  }
  if (after.workspace !== before.workspace) {
    args.push(`--workspace=${after.workspace}`);
  }
  return args.length ? ["config", ...args] : [];
}

/** Answers to `foo init`'s prompts, in order: language, compiler, VS Code, workspace. */
export function initInput(v: ConfigValues): string {
  return [v.language, v.compiler, v.code, v.workspace].map((s) => `${s}\n`).join("");
}

/** The `--language` choices from `foo config --help`, which depend on the installed foo version. */
export function parseLanguageChoices(help: string): string[] {
  const m = /--language\b[\s\S]*?\[possible values: ([^\]]+)\]/.exec(help);
  return m ? m[1].split(",").map((s) => s.trim()).filter(Boolean) : [];
}
