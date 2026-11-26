import { execFile } from "node:child_process";
import * as vscode from "vscode";

export class FooError extends Error {}

/**
 * Runs `foo --no-launch <args>`. The extension opens the folder and browser itself,
 * so foo must never launch them. Rejects with foo's stderr on a non-zero exit.
 */
export function runFoo(args: string[], input?: string): Promise<string> {
  const exe = vscode.workspace.getConfiguration("foo").get<string>("executablePath") || "foo";
  return new Promise((resolve, reject) => {
    const child = execFile(exe, ["--no-launch", ...args], { windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ENOENT") {
          reject(new FooError(vscode.l10n.t("Could not find the foo executable ({0}). Set foo.executablePath.", exe)));
        } else {
          reject(new FooError((stderr || stdout || err.message).trim()));
        }
        return;
      }
      resolve(stdout);
    });
    if (input !== undefined) {
      // foo may fail before reading every answer; its exit code reports that.
      child.stdin?.on("error", () => {});
      child.stdin?.end(input);
    }
  });
}
