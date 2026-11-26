import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { ApiBackend, type Backend, type FileChange, GitBackend, UploadError } from "./github.ts";
import {
  type FooConfig,
  type FooState,
  currentProblem,
  languageLabel,
  loadConfig,
  problemDir,
  problemIdFromDir,
  problemLanguage,
  sourceName,
} from "./fooState.ts";
import { parseProblemPage } from "./judge.ts";
import type { StatusStore } from "./problemStatus.ts";
import { type CaseResult, listTests, nextTestName, runTests, testsDir, writeTest } from "./testRunner.ts";
import { type IncludeItem, type OnExisting, type ProblemInfo, planUpload, renamedPath, updateIndex } from "./uploadPlan.ts";
import type { Node } from "./workbookTree.ts";

export interface Ctx {
  status: StatusStore;
  output: vscode.OutputChannel;
  getState(): FooState;
}

async function requireConfig(): Promise<FooConfig> {
  const config = await loadConfig();
  if (!config) {
    throw new UploadError(vscode.l10n.t("foo is not set up. Run `foo init` in a terminal."));
  }
  return config;
}

/** Tree node > the problem folder open in this window > foo's current problem. */
export async function resolveProblem(ctx: Ctx, node?: Node): Promise<{ id: number; dir: string; config: FooConfig } | undefined> {
  const config = await requireConfig();
  let id: number | undefined;
  if (node?.kind === "problem") {
    id = node.id;
  }
  if (id === undefined) {
    const editorPath = vscode.window.activeTextEditor?.document.uri.fsPath;
    const candidates = [
      editorPath && path.dirname(editorPath),
      editorPath && path.dirname(path.dirname(editorPath)),
      vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
    ];
    for (const c of candidates) {
      if (c && (id = problemIdFromDir(config, c)) !== undefined) {
        break;
      }
    }
  }
  id ??= currentProblem(ctx.getState());
  if (id === undefined) {
    vscode.window.showWarningMessage(vscode.l10n.t("No problem selected. Open a problem with foo first."));
    return undefined;
  }
  return { id, dir: problemDir(config, id), config };
}

// ---------------------------------------------------------------------------
// F5: copy the source, then run
// ---------------------------------------------------------------------------

async function copySource(): Promise<void> {
  const config = await requireConfig();
  const dir = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  const id = dir === undefined ? undefined : problemIdFromDir(config, dir);
  if (id === undefined) {
    return;
  }
  const name = sourceName(await problemLanguage(config, id));
  if (!name) {
    return;
  }
  // The open document, so the copy matches the editor even if saving failed.
  const doc = await vscode.workspace.openTextDocument(path.join(problemDir(config, id), name));
  await vscode.env.clipboard.writeText(doc.getText());
  vscode.window.setStatusBarMessage(`$(clippy) ${vscode.l10n.t("Copied {0} to the clipboard.", name)}`, 3000);
}

export async function copyAndRunCommand(): Promise<void> {
  await vscode.workspace.saveAll(false);
  try {
    await copySource();
  } finally {
    // A failed copy must not stop F5 from running.
    await vscode.commands.executeCommand("workbench.action.debug.start");
  }
}

// ---------------------------------------------------------------------------
// Local tests
// ---------------------------------------------------------------------------

function describe(r: CaseResult): string {
  const head = `[${r.verdict}] ${r.test.name}  (${r.ms} ms)`;
  switch (r.verdict) {
    case "WA":
      return `${head}\n    ${vscode.l10n.t("at {0}", String(r.diff?.at))}\n    expected: ${JSON.stringify(r.diff?.expected)}\n    actual:   ${JSON.stringify(r.diff?.actual)}`;
    case "ERR":
      return `${head}  exit=${r.exitCode}\n${r.stderr.trim().split("\n").slice(-15).map((l) => `    ${l}`).join("\n")}`;
    case "TLE":
      return `${head}  ${vscode.l10n.t("timed out (includes build time)")}`;
    default:
      return head;
  }
}

export async function runTestsCommand(ctx: Ctx, node?: Node): Promise<void> {
  const p = await resolveProblem(ctx, node);
  if (!p) {
    return;
  }
  const tests = await listTests(p.dir);
  if (tests.length === 0) {
    const add = vscode.l10n.t("Add test case");
    const imp = vscode.l10n.t("Import samples from saved HTML");
    const pick = await vscode.window.showWarningMessage(
      vscode.l10n.t("No test cases in {0}.", testsDir(p.dir)),
      add,
      imp,
    );
    if (pick === add) {
      await addTestCaseCommand(ctx, node);
    } else if (pick === imp) {
      await importSamplesCommand(ctx, node);
    }
    return;
  }

  const settings = vscode.workspace.getConfiguration("foo");
  const reveal = settings.get<string>("test.revealOutput", "onFailure");
  await vscode.workspace.saveAll(false);
  ctx.output.appendLine(`\n=== ${p.id} · ${new Date().toLocaleString()} ===`);
  if (reveal === "always") {
    ctx.output.show(true);
  }

  const results = await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: vscode.l10n.t("Testing {0}", String(p.id)),
      cancellable: true,
    },
    (progress, token) =>
      runTests(p.dir, tests, token, (r) => {
        ctx.output.appendLine(describe(r));
        progress.report({ increment: 100 / tests.length, message: `${r.test.name}: ${r.verdict}` });
      }),
  );

  const passed = results.filter((r) => r.verdict === "AC").length;
  const allPassed = passed === tests.length;
  ctx.output.appendLine(vscode.l10n.t("{0}/{1} passed", String(passed), String(tests.length)));
  await ctx.status.patch(p.id, { test: allPassed ? "passed" : "failed", testedAt: Date.now() });

  if (allPassed) {
    vscode.window.showInformationMessage(vscode.l10n.t("{0}: all {1} test cases passed.", String(p.id), String(tests.length)));
    if (settings.get<string>("github.trigger") === "onTestsPass") {
      await uploadCommand(ctx, node, true);
    }
  } else {
    if (reveal !== "never") {
      ctx.output.show(true);
    }
    const first = results.find((r) => r.verdict !== "AC");
    vscode.window.showErrorMessage(
      vscode.l10n.t("{0}: {1}/{2} passed (first failure: {3} on case {4}).", String(p.id), String(passed), String(tests.length), first?.verdict ?? "-", first?.test.name ?? "-"),
    );
  }
}

export async function addTestCaseCommand(ctx: Ctx, node?: Node): Promise<void> {
  const p = await resolveProblem(ctx, node);
  if (!p) {
    return;
  }
  const t = await writeTest(p.dir, await nextTestName(p.dir), "", "");
  await vscode.window.showTextDocument(vscode.Uri.file(t.inputPath), { viewColumn: vscode.ViewColumn.Active });
  await vscode.window.showTextDocument(vscode.Uri.file(t.outputPath), { viewColumn: vscode.ViewColumn.Beside, preview: false });
  vscode.window.showInformationMessage(vscode.l10n.t("Paste the input on the left and the expected output on the right, then save."));
}

export async function importSamplesCommand(ctx: Ctx, node?: Node): Promise<void> {
  const p = await resolveProblem(ctx, node);
  if (!p) {
    return;
  }
  const files = await vscode.window.showOpenDialog({
    canSelectMany: false,
    filters: { HTML: ["html", "htm"] },
    openLabel: vscode.l10n.t("Import"),
    title: vscode.l10n.t("Problem {0} page saved from your browser", String(p.id)),
  });
  if (!files?.[0]) {
    return;
  }
  const page = parseProblemPage(await fs.readFile(files[0].fsPath, "utf8"));
  if (page.samples.length === 0) {
    throw new UploadError(vscode.l10n.t("No samples found. Save the problem page itself (Ctrl+S) as HTML."));
  }
  await fs.mkdir(p.dir, { recursive: true });
  for (const [i, s] of page.samples.entries()) {
    await writeTest(p.dir, `sample${i + 1}`, s.input, s.output);
  }
  if (page.title) {
    await ctx.status.patch(p.id, { title: page.title });
  }
  vscode.window.showInformationMessage(
    vscode.l10n.t("Imported {0} samples for {1}{2}.", String(page.samples.length), String(p.id), page.title ? ` (${page.title})` : ""),
  );
}

export async function toggleSolvedCommand(ctx: Ctx, node?: Node): Promise<void> {
  const p = await resolveProblem(ctx, node);
  if (!p) {
    return;
  }
  await setSolved(ctx, p.id, !ctx.status.get(p.id).solved, node);
}

/** Shared by the toggle command and the tree checkbox. */
export async function setSolved(ctx: Ctx, id: number, solved: boolean, node?: Node): Promise<void> {
  await ctx.status.patch(id, { solved });
  if (solved && vscode.workspace.getConfiguration("foo").get<string>("github.trigger") === "onMarkSolved") {
    await uploadCommand(ctx, node, true);
  }
}

// ---------------------------------------------------------------------------
// GitHub upload
// ---------------------------------------------------------------------------

async function openBackend(): Promise<Backend> {
  const g = vscode.workspace.getConfiguration("foo.github");
  if (g.get<string>("method") === "git") {
    return GitBackend.open(g.get<string>("localPath", ""), g.get<boolean>("push", true));
  }
  let repo = g.get<string>("repository", "");
  if (!repo) {
    repo =
      (await vscode.window.showInputBox({
        prompt: vscode.l10n.t("GitHub repository for your solutions (owner/name)"),
        placeHolder: "onecu-21/baekjoon",
        validateInput: (v) => (/^[\w.-]+\/[\w.-]+$/.test(v.trim()) ? undefined : vscode.l10n.t("Use owner/name.")),
      }))?.trim() ?? "";
    if (!repo) {
      throw new UploadError(vscode.l10n.t("Upload cancelled."));
    }
    await g.update("repository", repo, vscode.ConfigurationTarget.Global);
  }
  return ApiBackend.open(repo, g.get<string>("branch", ""), g.get<boolean>("createIfMissing", true), g.get<string>("visibility", "private"));
}

export async function uploadCommand(ctx: Ctx, node?: Node, automatic = false): Promise<void> {
  const p = await resolveProblem(ctx, node);
  if (!p) {
    return;
  }
  const g = vscode.workspace.getConfiguration("foo.github");
  const st = ctx.status.get(p.id);

  if (g.get<boolean>("requireTestsPass", false) && st.test !== "passed") {
    const run = vscode.l10n.t("Run tests");
    const pick = await vscode.window.showWarningMessage(
      vscode.l10n.t("{0} has not passed its local tests, so it was not uploaded (foo.github.requireTestsPass).", String(p.id)),
      run,
    );
    if (pick === run) {
      await runTestsCommand(ctx, node);
    }
    return;
  }

  const lang = await problemLanguage(p.config, p.id);
  const srcName = sourceName(lang);
  if (!srcName) {
    throw new UploadError(vscode.l10n.t("Unknown language: {0}", lang));
  }
  let source: string;
  try {
    source = await fs.readFile(path.join(p.dir, srcName), "utf8");
  } catch {
    throw new UploadError(vscode.l10n.t("No source file at {0}.", path.join(p.dir, srcName)));
  }
  const include = g.get<IncludeItem[]>("include", ["source", "readme"]);
  const tests = include.includes("tests")
    ? await Promise.all(
        (await listTests(p.dir)).flatMap((t) => [t.inputPath, t.outputPath]).map(async (f) => ({
          name: path.basename(f),
          content: await fs.readFile(f, "utf8"),
        })),
      )
    : [];

  const state = ctx.getState();
  const inActive = state.collections.find((c) => c.url === state.activeUrl && c.problems.includes(p.id));
  const workbook = inActive ?? state.collections.find((c) => c.problems.includes(p.id));
  const date = new Date();
  const info: ProblemInfo = {
    id: p.id,
    title: st.title,
    lang,
    langLabel: languageLabel(lang),
    sourceName: srcName,
    source,
    tests,
    workbook: workbook?.title,
    index: workbook ? workbook.problems.indexOf(p.id) + 1 : undefined,
    result: st.solved ? "Accepted" : st.test === "passed" ? "Passed local tests" : "Not verified",
    date,
  };
  const plan = planUpload(info, {
    directoryTemplate: g.get<string>("directoryTemplate", "{lang}/{id}"),
    commitMessageTemplate: g.get<string>("commitMessageTemplate", "[{langLabel}] BOJ {id}"),
    readmeTemplate: g.get<string>("readmeTemplate", ""),
    include,
  });

  const backend = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t("Connecting to GitHub…") },
    () => openBackend(),
  );

  const onExisting = g.get<OnExisting>("onExisting", "overwrite");
  const changes: FileChange[] = [];
  const skipped: string[] = [];
  for (const f of plan.files) {
    const existing = await backend.read(f.path);
    if (existing === f.content) {
      continue;
    }
    if (existing !== undefined && f.kind === "source" && onExisting === "skip") {
      skipped.push(f.path);
      continue;
    }
    const target = existing !== undefined && f.kind === "source" && onExisting === "rename" ? renamedPath(f.path, date) : f.path;
    changes.push({ path: target, content: f.content });
  }
  if (g.get<boolean>("updateIndex", true) && changes.length > 0) {
    const indexFile = g.get<string>("indexFile", "README.md");
    const before = await backend.read(indexFile);
    const after = updateIndex(before, info, plan.directory);
    if (after !== before) {
      changes.push({ path: indexFile, content: after });
    }
  }

  if (changes.length === 0) {
    vscode.window.showInformationMessage(
      skipped.length
        ? vscode.l10n.t("{0} already exists in {1}; skipped (foo.github.onExisting = skip).", skipped.join(", "), backend.label)
        : vscode.l10n.t("{0} is already up to date in {1}.", String(p.id), backend.label),
    );
    return;
  }

  if (g.get<boolean>("confirmBeforeUpload", true)) {
    const ok = vscode.l10n.t("Upload");
    const pick = await vscode.window.showInformationMessage(
      automatic ? vscode.l10n.t("Upload {0} to {1}?", String(p.id), backend.label) : vscode.l10n.t("Upload to {0}?", backend.label),
      { modal: true, detail: `${plan.message}\n\n${changes.map((c) => `• ${c.path}`).join("\n")}` },
      ok,
    );
    if (pick !== ok) {
      return;
    }
  }

  const url = await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t("Uploading {0}…", String(p.id)) },
    () => backend.commit(changes, plan.message),
  );
  await ctx.status.patch(p.id, { uploadedAt: Date.now(), uploadUrl: url });
  ctx.output.appendLine(`[upload] ${p.id} -> ${backend.label}: ${changes.map((c) => c.path).join(", ")}${url ? ` (${url})` : ""}`);

  if (url && g.get<boolean>("openAfterUpload", false)) {
    await vscode.env.openExternal(vscode.Uri.parse(url));
    return;
  }
  const open = vscode.l10n.t("Open commit");
  const pick = await vscode.window.showInformationMessage(
    vscode.l10n.t("Uploaded {0} to {1}.", String(p.id), backend.label),
    ...(url ? [open] : []),
  );
  if (pick === open && url) {
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }
}
