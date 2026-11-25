import * as vscode from "vscode";

export interface ProblemStatus {
  /** Result of the last local test run. */
  test?: "passed" | "failed";
  testedAt?: number;
  /** Marked by the user as accepted on BOJ (we can't check BOJ ourselves). */
  solved?: boolean;
  /** From a saved problem page (Import samples). */
  title?: string;
  uploadedAt?: number;
  uploadUrl?: string;
}

const KEY = "foo.problemStatus";

/**
 * Per-problem status in the extension's globalState, so nothing extra is written into
 * problem folders (which may be uploaded) and foo's own state files stay untouched.
 */
export class StatusStore {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  private readonly memento: vscode.Memento;

  constructor(memento: vscode.Memento) {
    this.memento = memento;
  }

  private all(): Record<string, ProblemStatus> {
    return this.memento.get<Record<string, ProblemStatus>>(KEY, {});
  }

  get(id: number): ProblemStatus {
    return this.all()[id] ?? {};
  }

  async patch(id: number, patch: Partial<ProblemStatus>): Promise<ProblemStatus> {
    const all = this.all();
    const next = { ...all[id], ...patch };
    await this.memento.update(KEY, { ...all, [id]: next });
    this.changed.fire();
    return next;
  }
}
