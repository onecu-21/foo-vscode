import * as vscode from "vscode";
import { type Collection, type FooState, problemUrl } from "./fooState.ts";

export type Node =
  | { kind: "collection"; collection: Collection; active: boolean }
  | { kind: "problem"; collection: Collection; index: number; id: number; current: boolean };

export class WorkbookTree implements vscode.TreeDataProvider<Node> {
  private state: FooState = { activeUrl: undefined, collections: [] };
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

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
    const item = new vscode.TreeItem(String(node.id), vscode.TreeItemCollapsibleState.None);
    item.id = `${node.collection.url}#${node.index}`;
    item.description = `#${node.index + 1}`;
    item.tooltip = problemUrl(node.id);
    item.iconPath = new vscode.ThemeIcon(node.current ? "debug-stackframe" : "circle-small");
    item.contextValue = "problem";
    item.command = {
      command: "foo.goToProblem",
      title: vscode.l10n.t("Open problem"),
      arguments: [node],
    };
    return item;
  }
}
