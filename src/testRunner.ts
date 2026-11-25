import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { type CompareMode, type CompareResult, compareOutput } from "./judge.ts";

export interface TestCase {
  name: string;
  inputPath: string;
  outputPath: string;
}

export type Verdict = "AC" | "WA" | "TLE" | "ERR";

export interface CaseResult {
  test: TestCase;
  verdict: Verdict;
  ms: number;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  diff?: CompareResult;
}

export function testsDir(problemDir: string): string {
  const dir = vscode.workspace.getConfiguration("foo").get<string>("test.directory") || "tests";
  return path.join(problemDir, dir);
}

/** Pairs `<name>.in` with `<name>.out` (or `.ans`), sorted naturally (1, 2, 10). */
export async function listTests(problemDir: string): Promise<TestCase[]> {
  const dir = testsDir(problemDir);
  let names: string[];
  try {
    names = await fs.readdir(dir);
  } catch {
    return [];
  }
  const set = new Set(names);
  return names
    .filter((n) => n.endsWith(".in"))
    .map((n) => n.slice(0, -3))
    .flatMap((base) => {
      const out = [`${base}.out`, `${base}.ans`].find((o) => set.has(o));
      return out ? [{ name: base, inputPath: path.join(dir, `${base}.in`), outputPath: path.join(dir, out) }] : [];
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** Next free numeric case name in the tests folder. */
export async function nextTestName(problemDir: string): Promise<string> {
  const existing = new Set((await listTests(problemDir)).map((t) => t.name));
  let n = 1;
  while (existing.has(String(n))) {
    n++;
  }
  return String(n);
}

export async function writeTest(problemDir: string, name: string, input: string, output: string): Promise<TestCase> {
  const dir = testsDir(problemDir);
  await fs.mkdir(dir, { recursive: true });
  const inputPath = path.join(dir, `${name}.in`);
  const outputPath = path.join(dir, `${name}.out`);
  await fs.writeFile(inputPath, input);
  await fs.writeFile(outputPath, output);
  return { name, inputPath, outputPath };
}

function killTree(pid: number | undefined): void {
  if (pid === undefined) {
    return;
  }
  if (process.platform === "win32") {
    // foo spawns the compiler and then the solution; kill the whole tree.
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  } else {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // already gone
    }
  }
}

/** Runs `foo __run` (build + run, as F5 does) in the problem folder with the case's input on stdin. */
function runOnce(problemDir: string, input: string, timeoutMs: number, token: vscode.CancellationToken) {
  const exe = vscode.workspace.getConfiguration("foo").get<string>("executablePath") || "foo";
  return new Promise<{ stdout: string; stderr: string; exitCode: number | null; ms: number; timedOut: boolean }>(
    (resolve, reject) => {
      const started = Date.now();
      const child = spawn(exe, ["__run"], {
        cwd: problemDir,
        windowsHide: true,
        detached: process.platform !== "win32",
      });
      let stdout = "";
      let stderr = "";
      let timedOut = false;
      child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
      child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child.pid);
      }, timeoutMs);
      const cancel = token.onCancellationRequested(() => killTree(child.pid));
      child.on("error", (e) => {
        clearTimeout(timer);
        cancel.dispose();
        reject(e);
      });
      child.on("close", (exitCode) => {
        clearTimeout(timer);
        cancel.dispose();
        resolve({ stdout, stderr, exitCode, ms: Date.now() - started, timedOut });
      });
      child.stdin.on("error", () => {
        // The program may exit without reading all input.
      });
      child.stdin.end(input);
    },
  );
}

export async function runTests(
  problemDir: string,
  tests: TestCase[],
  token: vscode.CancellationToken,
  onResult: (r: CaseResult) => void,
): Promise<CaseResult[]> {
  const settings = vscode.workspace.getConfiguration("foo");
  const timeoutMs = settings.get<number>("test.timeoutMs", 10000);
  const mode = settings.get<CompareMode>("test.compare", "lenient");
  const tolerance = settings.get<number>("test.floatTolerance", 1e-6);
  const stopOnFailure = settings.get<boolean>("test.stopOnFirstFailure", false);

  const results: CaseResult[] = [];
  for (const test of tests) {
    if (token.isCancellationRequested) {
      break;
    }
    const [input, expected] = await Promise.all([
      fs.readFile(test.inputPath, "utf8"),
      fs.readFile(test.outputPath, "utf8"),
    ]);
    const run = await runOnce(problemDir, input, timeoutMs, token);
    let verdict: Verdict;
    let diff: CompareResult | undefined;
    if (run.timedOut) {
      verdict = "TLE";
    } else if (run.exitCode !== 0) {
      verdict = "ERR";
    } else {
      diff = compareOutput(expected, run.stdout, mode, tolerance);
      verdict = diff.ok ? "AC" : "WA";
    }
    const result: CaseResult = { test, verdict, ms: run.ms, stdout: run.stdout, stderr: run.stderr, exitCode: run.exitCode, diff };
    results.push(result);
    onResult(result);
    if (stopOnFailure && verdict !== "AC") {
      break;
    }
  }
  return results;
}
