// Webview form for foo's settings. Every change goes through the foo CLI.
import { randomBytes } from "node:crypto";
import * as path from "node:path";
import * as vscode from "vscode";
import { type ConfigValues, configArgs, initInput, parseLanguageChoices } from "./configForm.ts";
import { runFoo } from "./fooCli.ts";
import { LANGUAGE_LABELS, languageLabel, loadConfig } from "./fooState.ts";

type PathField = "workspace" | "compiler" | "code";

type Message =
  | { type: "ready" }
  | { type: "save"; values: ConfigValues }
  | { type: "browse"; field: PathField }
  | { type: "extensionSettings" };

let panel: vscode.WebviewPanel | undefined;

export async function openSettingsPanel(extensionId: string, onSaved: () => Promise<void>): Promise<void> {
  if (panel) {
    panel.reveal();
    return;
  }
  const current = vscode.window.createWebviewPanel("foo.settings", vscode.l10n.t("foo Settings"), vscode.ViewColumn.Active, {
    enableScripts: true,
    retainContextWhenHidden: true,
    localResourceRoots: [],
  });
  panel = current;
  current.onDidDispose(() => (panel = undefined));

  /** What the form was filled with; only the user's edits against this are saved. */
  let baseline: ConfigValues | undefined;

  const load = async (notice?: string) => {
    const config = await loadConfig();
    baseline = config && {
      language: config.language,
      workspace: config.workspace,
      compiler: config.compiler ?? "",
      code: config.code ?? "",
    };
    const supported = parseLanguageChoices(await runFoo(["config", "--help"]));
    const languages = (supported.length ? supported : Object.keys(LANGUAGE_LABELS)).map((value) => ({
      value,
      label: languageLabel(value),
    }));
    await current.webview.postMessage({
      type: "load",
      initialized: baseline !== undefined,
      values: baseline ?? { language: "cpp", workspace: "", compiler: "", code: "" },
      languages,
      notice,
    });
  };

  const save = async (raw: ConfigValues) => {
    const values: ConfigValues = {
      language: raw.language,
      workspace: raw.workspace.trim(),
      compiler: raw.compiler.trim(),
      code: raw.code.trim(),
    };
    // foo would resolve a relative path against the extension host's directory.
    if (!path.isAbsolute(values.workspace)) {
      throw new Error(vscode.l10n.t("Choose a full path for the workspace folder."));
    }
    if (baseline) {
      const args = configArgs(baseline, values);
      if (args.length === 0) {
        await load(vscode.l10n.t("Nothing to save."));
        return;
      }
      await runFoo(args);
    } else {
      await runFoo(["init"], initInput(values));
    }
    await onSaved();
    await load(vscode.l10n.t("Saved."));
  };

  current.webview.onDidReceiveMessage(async (m: Message) => {
    try {
      if (m.type === "ready") {
        await load();
      } else if (m.type === "save") {
        await save(m.values);
      } else if (m.type === "browse") {
        const folder = m.field === "workspace";
        const picked = await vscode.window.showOpenDialog({
          canSelectMany: false,
          canSelectFiles: !folder,
          canSelectFolders: folder,
          openLabel: vscode.l10n.t("Select"),
        });
        if (picked?.[0]) {
          await current.webview.postMessage({ type: "picked", field: m.field, value: picked[0].fsPath });
        }
      } else {
        await vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${extensionId}`);
      }
    } catch (e) {
      await current.webview.postMessage({ type: "error", message: e instanceof Error ? e.message : String(e) });
    }
  });

  current.webview.html = html();
}

function escape(s: string): string {
  return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function html(): string {
  const nonce = randomBytes(16).toString("hex");
  const t = (s: string) => escape(s);
  const browse = t(vscode.l10n.t("Browse…"));
  const auto = t(vscode.l10n.t("Auto-detect"));
  const pathRow = (field: PathField, label: string, hint: string, placeholder = "") => `
    <label for="${field}">${t(label)}</label>
    <div class="row">
      <input id="${field}" type="text" spellcheck="false" placeholder="${placeholder}">
      <button type="button" class="secondary" data-browse="${field}">${browse}</button>
    </div>
    <p class="hint">${t(hint)}</p>`;

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';">
<style nonce="${nonce}">
  body { font-family: var(--vscode-font-family); color: var(--vscode-foreground); max-width: 640px; padding: 0 20px 20px; }
  label { display: block; margin-top: 20px; font-weight: 600; }
  .row { display: flex; gap: 8px; margin-top: 6px; }
  input, select { flex: 1; padding: 5px 8px; color: var(--vscode-input-foreground); background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, transparent); }
  input:focus, select:focus { outline: 1px solid var(--vscode-focusBorder); }
  button { padding: 5px 14px; border: none; cursor: pointer; color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button:disabled { opacity: 0.5; cursor: default; }
  .hint { margin: 4px 0 0; color: var(--vscode-descriptionForeground); }
  .actions { display: flex; gap: 8px; margin-top: 28px; }
  #message { margin-top: 16px; white-space: pre-wrap; }
  #message.error { color: var(--vscode-errorForeground); }
</style>
</head>
<body>
  <h2>${t(vscode.l10n.t("foo Settings"))}</h2>
  <p class="hint" id="setup" hidden>${t(vscode.l10n.t("foo is not set up yet. Fill this in and save to set it up."))}</p>
  <form id="form">
    <label for="language">${t(vscode.l10n.t("Default language"))}</label>
    <div class="row"><select id="language"></select></div>
    <p class="hint">${t(vscode.l10n.t("Used for new problems. Existing problem folders keep their language."))}</p>
    ${pathRow("workspace", vscode.l10n.t("Workspace folder"), vscode.l10n.t("Problem folders are created here."))}
    ${pathRow("compiler", vscode.l10n.t("Compiler or interpreter"), vscode.l10n.t("Leave empty to auto-detect. Changing the language clears this."), auto)}
    ${pathRow("code", vscode.l10n.t("VS Code executable"), vscode.l10n.t("Used by foo in a terminal. Leave empty to auto-detect."), auto)}
    <div class="actions">
      <button type="submit" id="save" disabled>${t(vscode.l10n.t("Save"))}</button>
      <button type="button" class="secondary" id="extension">${t(vscode.l10n.t("Extension settings"))}</button>
    </div>
  </form>
  <div id="message" role="status"></div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const $ = (id) => document.getElementById(id);
  const fields = ["language", "workspace", "compiler", "code"];
  const show = (text, error) => {
    $("message").textContent = text || "";
    $("message").className = error ? "error" : "";
  };
  $("form").addEventListener("submit", (e) => {
    e.preventDefault();
    $("save").disabled = true;
    show("");
    vscode.postMessage({ type: "save", values: Object.fromEntries(fields.map((f) => [f, $(f).value])) });
  });
  $("language").addEventListener("change", () => { $("compiler").value = ""; });
  for (const b of document.querySelectorAll("[data-browse]")) {
    b.addEventListener("click", () => vscode.postMessage({ type: "browse", field: b.dataset.browse }));
  }
  $("extension").addEventListener("click", () => vscode.postMessage({ type: "extensionSettings" }));
  window.addEventListener("message", ({ data }) => {
    if (data.type === "load") {
      $("language").replaceChildren(...data.languages.map((l) => new Option(l.label, l.value)));
      for (const f of fields) $(f).value = data.values[f];
      $("setup").hidden = data.initialized;
      $("save").disabled = false;
      show(data.notice);
    } else if (data.type === "picked") {
      $(data.field).value = data.value;
    } else if (data.type === "error") {
      $("save").disabled = false;
      show(data.message, true);
    }
  });
  vscode.postMessage({ type: "ready" });
</script>
</body>
</html>`;
}
