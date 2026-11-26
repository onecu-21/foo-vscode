import * as vscode from "vscode";
import { type Collection, type FooState, problemUrl } from "./fooState.ts";
import type { StatusStore } from "./problemStatus.ts";

export type Node =
  | { kind: "collection"; collection: Collection; active: boolean }
  | { kind: "problem"; collection: Collection; index: number; id: number; current: boolean };

export class WorkbookTree implements vscode.TreeDataProvider<Node> {
  private state: FooState = { activeUrl: undefined, collections: [] };
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  private readonly status: StatusStore;

  constructor(status: StatusStore) {
    this.status = status;
    status.onDidChange(() => this.changed.fire());
  }

  update(state: FooState): void {
    this.state = state;
    this.changed.fire();
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      return this.state.collections.map((collection) => ({
        kind: "collection",
        collection,
        active: collection.url === this.state.activeUrl,
      }));
    }
    if (node.kind === "collection") {
      const c = node.collection;
      return c.problems.map((id, index) => ({
        kind: "problem",
        collection: c,
        index,
        id,
        current: node.active && index === c.position,
      }));
    }
    return [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (node.kind === "collection") {
      const c = node.collection;
      const item = new vscode.TreeItem(
        c.title,
        node.active ? vscode.TreeItemCollapsibleState.Expanded : vscode.TreeItemCollapsibleState.Collapsed,
      );
      item.id = c.url;
      item.description = `${c.position + 1}/${c.problems.length}`;
      item.tooltip = c.url;
      item.iconPath = new vscode.ThemeIcon(node.active ? "book" : "library");
      item.contextValue = "collection";
      return item;
    }
    const st = this.status.get(node.id);
    const item = new vscode.TreeItem(
      st.title ? `${node.id} ${st.title}` : String(node.id),
      vscode.TreeItemCollapsibleState.None,
    );
    item.id = `${node.collection.url}#${node.index}`;
    const marks = [`#${node.index + 1}`];
    if (node.current) {
      marks.push(vscode.l10n.t("current"));
    }
    if (st.uploadedAt) {
      marks.push("↑");
    }
    item.description = marks.join(" · ");
    const verdict = st.solved
      ? vscode.l10n.t("Accepted (marked)")
      : st.test === "passed"
        ? vscode.l10n.t("Local tests passed")
        : st.test === "failed"
          ? vscode.l10n.t("Local tests failed")
          : vscode.l10n.t("Not tested");
    item.tooltip = `${problemUrl(node.id)}\n${verdict}`;
    item.iconPath = st.solved
      ? new vscode.ThemeIcon("pass-filled", new vscode.ThemeColor("testing.iconPassed"))
      : st.test === "passed"
        ? new vscode.ThemeIcon("check", new vscode.ThemeColor("testing.iconPassed"))
        : st.test === "failed"
          ? new vscode.ThemeIcon("error", new vscode.ThemeColor("testing.iconFailed"))
          : new vscode.ThemeIcon(node.current ? "debug-stackframe" : "circle-small");
    item.contextValue = "problem";
    item.checkboxState = {
      state: st.solved ? vscode.TreeItemCheckboxState.Checked : vscode.TreeItemCheckboxState.Unchecked,
      tooltip: vscode.l10n.t("Accepted on BOJ"),
    };
    item.command = {
      command: "foo.goToProblem",
      title: vscode.l10n.t("Open problem"),
      arguments: [node],
    };
    return item;
  }
}
