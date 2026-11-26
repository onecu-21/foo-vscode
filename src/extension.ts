import * as path from "node:path";
import * as vscode from "vscode";
import { FooError, runFoo } from "./fooCli.ts";
import {
  activeCollection,
  configDir,
  currentProblem,
  type FooConfig,
  type FooState,
  languageLabel,
  loadConfig,
  loadState,
  problemDir,
  problemIdFromDir,
  problemLanguage,
  problemUrl,
} from "./fooState.ts";
import {
  type Ctx,
  addTestCaseCommand,
  copyAndRunCommand,
  importSamplesCommand,
  runTestsCommand,
  setSolved,
  toggleSolvedCommand,
  uploadCommand,
} from "./problemCommands.ts";
import { StatusStore } from "./problemStatus.ts";
import { openSettingsPanel } from "./settingsPanel.ts";
import { type Node, WorkbookTree } from "./workbookTree.ts";

let state: FooState = { activeUrl: undefined, collections: [] };
let config: FooConfig | undefined;

export function activate(context: vscode.ExtensionContext): void {
  const statusStore = new StatusStore(context.globalState);
  const output = vscode.window.createOutputChannel("foo");
  const ctx: Ctx = { status: statusStore, output, getState: () => state };
  const tree = new WorkbookTree(statusStore);
  const treeView = vscode.window.createTreeView("foo.workbooks", {
    treeDataProvider: tree,
    manageCheckboxStateManually: true,
  });
  treeView.onDidChangeCheckboxState((e) =>
    guarded(async () => {
      for (const [node, checked] of e.items) {
        if (node.kind === "problem") {
          await setSolved(ctx, node.id, checked === vscode.TreeItemCheckboxState.Checked, node);
        }
      }
    }),
  );
  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = "foo.menu";

  const refresh = async () => {
    try {
      [state, config] = await Promise.all([loadState(), loadConfig()]);
    } catch (e) {
      vscode.window.showErrorMessage(vscode.l10n.t("Could not read foo settings: {0}", String(e)));
      return;
    }
    tree.update(state);
    // Gates the F5 keybinding to foo problem folders.
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
    await vscode.commands.executeCommand(
      "setContext",
      "foo.inProblemFolder",
      !!(config && folder && problemIdFromDir(config, folder) !== undefined),
    );
    await updateStatus(status);
  };

  // foo writes state.toml via temp file + rename, so watch the directory's files.
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.file(configDir()), "*.toml"),
  );
  watcher.onDidChange(refresh);
  watcher.onDidCreate(refresh);
  watcher.onDidDelete(refresh);

  const reg = (id: string, fn: (...args: any[]) => Promise<unknown>) =>
    vscode.commands.registerCommand(id, (...args) => guarded(() => fn(...args)));

  context.subscriptions.push(
    treeView,
    status,
    watcher,
    reg("foo.refresh", refresh),
    reg("foo.start", () => navigate(["start"])),
    reg("foo.next", () => navigate(["next"])),
    reg("foo.before", () => navigate(["before"])),
    reg("foo.goToProblem", goToProblem),
    reg("foo.openProblem", openProblem),
    reg("foo.remember", remember),
    reg("foo.openInBrowser", async (node?: Node) => {
      const id = node?.kind === "problem" ? node.id : currentProblem(state);
      if (id !== undefined) {
        await vscode.env.openExternal(vscode.Uri.parse(problemUrl(id)));
      }
    }),
    reg("foo.menu", menu),
    reg("foo.copyAndRun", copyAndRunCommand),
    reg("foo.settings", () => openSettingsPanel(context.extension.id, refresh)),
    reg("foo.runTests", (node?: Node) => runTestsCommand(ctx, node)),
    reg("foo.addTestCase", (node?: Node) => addTestCaseCommand(ctx, node)),
    reg("foo.importSamples", (node?: Node) => importSamplesCommand(ctx, node)),
    reg("foo.toggleSolved", (node?: Node) => toggleSolvedCommand(ctx, node)),
    reg("foo.uploadToGitHub", (node?: Node) => uploadCommand(ctx, node)),
    output,
  );

  void refresh();
}

export function deactivate(): void {}

async function guarded(fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    vscode.window.showErrorMessage(`foo: ${msg}`);
  }
}

async function updateStatus(status: vscode.StatusBarItem): Promise<void> {
  const c = activeCollection(state);
  const id = currentProblem(state);
  if (!c || id === undefined || !config) {
    status.hide();
    return;
  }
  const lang = languageLabel(await problemLanguage(config, id));
  status.text = `$(book) ${id} · ${c.position + 1}/${c.problems.length} · ${lang}`;
  status.tooltip = c.title;
  status.show();
}

/** Runs a foo command that moves the position, then opens the resulting problem. */
async function navigate(args: string[]): Promise<void> {
  await runFoo(args);
  state = await loadState();
  const id = currentProblem(state);
  if (id !== undefined) {
    await openWorkspace(id);
  }
}

async function goToProblem(node: Node): Promise<void> {
  if (node.kind !== "problem") {
    return;
  }
  if (node.collection.url !== state.activeUrl) {
    await runFoo(["remember", node.collection.url]);
  }
  await navigate(["start", String(node.index + 1)]);
}

async function openProblem(): Promise<void> {
  const input = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("Problem number"),
    validateInput: (v) => (/^\d+$/.test(v.trim()) ? undefined : vscode.l10n.t("Enter a number.")),
  });
  if (!input) {
    return;
  }
  const id = Number(input.trim());
  await runFoo(["open", String(id)]);
  await openWorkspace(id);
}

/** Browser first (new tab if the browser is running), then the folder, since opening it may reload this window. */
async function openWorkspace(id: number): Promise<void> {
  const settings = vscode.workspace.getConfiguration("foo");
  config ??= await loadConfig();
  if (!config) {
    throw new FooError(vscode.l10n.t("foo is not set up. Run `foo init` in a terminal."));
  }
  if (settings.get<boolean>("openBrowser", true)) {
    await vscode.env.openExternal(vscode.Uri.parse(problemUrl(id)));
  }
  const dir = problemDir(config, id);
  const current = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  if (current && path.relative(current, dir) === "") {
    return;
  }
  await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(dir), {
    forceNewWindow: settings.get<string>("openFolderIn") === "newWindow",
  });
}

async function remember(): Promise<void> {
  type Pick = vscode.QuickPickItem & { action: "select" | "html" | "manual"; url?: string };
  const picks: Pick[] = [
    { label: `$(file-code) ${vscode.l10n.t("Import from saved HTML…")}`, action: "html" },
    { label: `$(edit) ${vscode.l10n.t("Enter title and problem numbers…")}`, action: "manual" },
    ...state.collections.map(
      (c): Pick => ({
        label: `$(book) ${c.title}`,
        description: c.url,
        action: "select",
        url: c.url,
      }),
    ),
  ];
  const pick = await vscode.window.showQuickPick(picks, {
    placeHolder: vscode.l10n.t("Select a stored workbook or add a new one"),
  });
  if (!pick) {
    return;
  }
  if (pick.action === "select") {
    await navigate(["remember", pick.url!]);
    return;
  }

  const url = await vscode.window.showInputBox({
    prompt: vscode.l10n.t("Workbook or step URL"),
    placeHolder: "https://www.acmicpc.net/workbook/view/42",
    validateInput: (v) =>
      /acmicpc\.net\/(workbook\/view|step)\/\d+/.test(v)
        ? undefined
        : vscode.l10n.t("Use a /workbook/view/<ID> or /step/<ID> URL."),
  });
  if (!url) {
    return;
  }

  if (pick.action === "html") {
    const files = await vscode.window.showOpenDialog({
      canSelectMany: false,
      filters: { HTML: ["html", "htm"] },
      openLabel: vscode.l10n.t("Import"),
    });
    if (!files?.[0]) {
      return;
    }
    await runFoo(["remember", url.trim(), "--html", files[0].fsPath]);
  } else {
    const title = await vscode.window.showInputBox({ prompt: vscode.l10n.t("Workbook title") });
    if (!title) {
      return;
    }
    const problems = await vscode.window.showInputBox({
      prompt: vscode.l10n.t("Problem numbers in workbook order, comma-separated"),
      placeHolder: "1000,1001,2557",
      validateInput: (v) =>
        /^\s*\d+(\s*,\s*\d+)*\s*$/.test(v) ? undefined : vscode.l10n.t("Use comma-separated numbers."),
    });
    if (!problems) {
      return;
    }
    await runFoo(["remember", url.trim(), "--title", title, "--problems", problems.replace(/\s+/g, "")]);
  }
  vscode.window.showInformationMessage(vscode.l10n.t("Workbook saved. Press Start to open the current problem."));
}

async function menu(): Promise<void> {
  const items: (vscode.QuickPickItem & { command: string })[] = [
    { label: `$(arrow-right) ${vscode.l10n.t("Next problem")}`, command: "foo.next" },
    { label: `$(arrow-left) ${vscode.l10n.t("Previous problem")}`, command: "foo.before" },
    { label: `$(beaker) ${vscode.l10n.t("Run tests")}`, command: "foo.runTests" },
    { label: `$(add) ${vscode.l10n.t("Add test case")}`, command: "foo.addTestCase" },
    { label: `$(file-code) ${vscode.l10n.t("Import samples from saved HTML")}`, command: "foo.importSamples" },
    { label: `$(pass) ${vscode.l10n.t("Toggle accepted")}`, command: "foo.toggleSolved" },
    { label: `$(github) ${vscode.l10n.t("Upload to GitHub")}`, command: "foo.uploadToGitHub" },
    { label: `$(globe) ${vscode.l10n.t("Open in browser")}`, command: "foo.openInBrowser" },
    { label: `$(search) ${vscode.l10n.t("Open problem by number")}`, command: "foo.openProblem" },
    { label: `$(add) ${vscode.l10n.t("Add or select workbook")}`, command: "foo.remember" },
    { label: `$(gear) ${vscode.l10n.t("foo Settings")}`, command: "foo.settings" },
  ];
  const pick = await vscode.window.showQuickPick(items);
  if (pick) {
    await vscode.commands.executeCommand(pick.command);
  }
}
