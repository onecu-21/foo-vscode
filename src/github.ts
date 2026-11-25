import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";

export interface FileChange {
  path: string;
  content: string;
}

/** Where uploads go. `read` returns undefined for a missing file. */
export interface Backend {
  readonly label: string;
  read(filePath: string): Promise<string | undefined>;
  /** Commits the files in one commit; returns a URL to show, if any. */
  commit(files: FileChange[], message: string): Promise<string | undefined>;
}

export class UploadError extends Error {}

// ---------------------------------------------------------------------------
// GitHub REST API, authenticated with VS Code's built-in GitHub account.
// ---------------------------------------------------------------------------

interface RepoInfo {
  default_branch: string;
  html_url: string;
  size: number;
}

export class ApiBackend implements Backend {
  readonly label: string;
  private branch = "";
  private empty = false;

  private readonly token: string;
  private readonly owner: string;
  private readonly repo: string;

  private constructor(token: string, owner: string, repo: string) {
    this.token = token;
    this.owner = owner;
    this.repo = repo;
    this.label = `${owner}/${repo}`;
  }

  static async open(fullName: string, branch: string, createIfMissing: boolean, visibility: string): Promise<ApiBackend> {
    const [owner, repo] = fullName.split("/");
    if (!owner || !repo) {
      throw new UploadError(vscode.l10n.t("Set foo.github.repository to owner/name."));
    }
    const session = await vscode.authentication.getSession("github", ["repo"], { createIfNone: true });
    const api = new ApiBackend(session.accessToken, owner, repo);

    let info = await api.request<RepoInfo>("GET", `/repos/${owner}/${repo}`, undefined, [404]);
    if (!info) {
      if (!createIfMissing) {
        throw new UploadError(vscode.l10n.t("Repository {0} does not exist.", fullName));
      }
      const isSelf = owner.toLowerCase() === session.account.label.toLowerCase();
      info = await api.request<RepoInfo>("POST", isSelf ? "/user/repos" : `/orgs/${owner}/repos`, {
        name: repo,
        private: visibility !== "public",
        auto_init: true,
        description: "Baekjoon Online Judge solutions",
      });
    }
    api.branch = branch || info!.default_branch;
    // A repo with no commits has no refs, so the Git Data API can't be used yet.
    const head = await api.request("GET", `/repos/${owner}/${repo}/git/ref/heads/${info!.default_branch}`, undefined, [404, 409]);
    api.empty = !head;
    if (!api.empty && api.branch !== info!.default_branch) {
      const ref = await api.request("GET", api.refPath(), undefined, [404]);
      if (!ref) {
        const base = head as { object: { sha: string } };
        await api.request("POST", `/repos/${owner}/${repo}/git/refs`, { ref: `refs/heads/${api.branch}`, sha: base.object.sha });
      }
    }
    return api;
  }

  private refPath() {
    return `/repos/${this.owner}/${this.repo}/git/ref/heads/${this.branch}`;
  }

  private async request<T = unknown>(method: string, url: string, body?: unknown, allow: number[] = []): Promise<T | undefined> {
    const res = await fetch(`https://api.github.com${url}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "foo-vscode",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (allow.includes(res.status)) {
      return undefined;
    }
    if (!res.ok) {
      const text = await res.text();
      let msg = text;
      try {
        msg = (JSON.parse(text) as { message?: string }).message ?? text;
      } catch {
        // not JSON
      }
      throw new UploadError(`GitHub ${res.status} ${method} ${url}: ${msg}`);
    }
    return res.status === 204 ? undefined : ((await res.json()) as T);
  }

  async read(filePath: string): Promise<string | undefined> {
    if (this.empty) {
      return undefined;
    }
    const encoded = filePath.split("/").map(encodeURIComponent).join("/");
    const file = await this.request<{ content?: string; type: string }>(
      "GET",
      `/repos/${this.owner}/${this.repo}/contents/${encoded}?ref=${encodeURIComponent(this.branch)}`,
      undefined,
      [404],
    );
    if (!file || file.type !== "file" || file.content === undefined) {
      return undefined;
    }
    return Buffer.from(file.content, "base64").toString("utf8");
  }

  async commit(files: FileChange[], message: string): Promise<string | undefined> {
    if (this.empty) {
      return this.commitToEmpty(files, message);
    }
    const ref = await this.request<{ object: { sha: string } }>("GET", this.refPath());
    const parent = ref!.object.sha;
    const parentCommit = await this.request<{ tree: { sha: string } }>("GET", `/repos/${this.owner}/${this.repo}/git/commits/${parent}`);
    const tree = await this.request<{ sha: string }>("POST", `/repos/${this.owner}/${this.repo}/git/trees`, {
      base_tree: parentCommit!.tree.sha,
      tree: files.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content })),
    });
    const commit = await this.request<{ sha: string; html_url: string }>("POST", `/repos/${this.owner}/${this.repo}/git/commits`, {
      message,
      tree: tree!.sha,
      parents: [parent],
    });
    await this.request("PATCH", `/repos/${this.owner}/${this.repo}/git/refs/heads/${this.branch}`, { sha: commit!.sha });
    return commit!.html_url;
  }

  /** Contents API, one commit per file; only used until the repo has its first commit. */
  private async commitToEmpty(files: FileChange[], message: string): Promise<string | undefined> {
    let url: string | undefined;
    for (const f of files) {
      const encoded = f.path.split("/").map(encodeURIComponent).join("/");
      const res = await this.request<{ commit: { html_url: string } }>("PUT", `/repos/${this.owner}/${this.repo}/contents/${encoded}`, {
        message,
        content: Buffer.from(f.content, "utf8").toString("base64"),
        branch: this.branch,
      });
      url = res?.commit.html_url;
    }
    this.empty = false;
    return url;
  }
}

// ---------------------------------------------------------------------------
// A local clone, committed with the git CLI (uses the user's own git credentials).
// ---------------------------------------------------------------------------

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", args, { cwd, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new UploadError(`git ${args[0]}: ${(stderr || err.message).trim()}`));
      } else {
        resolve(stdout);
      }
    });
  });
}

export class GitBackend implements Backend {
  readonly label: string;

  private readonly root: string;
  private readonly push: boolean;

  private constructor(root: string, push: boolean) {
    this.root = root;
    this.push = push;
    this.label = root;
  }

  static async open(localPath: string, push: boolean): Promise<GitBackend> {
    if (!localPath) {
      throw new UploadError(vscode.l10n.t("Set foo.github.localPath to a local clone of your solutions repository."));
    }
    const root = (await git(localPath, ["rev-parse", "--show-toplevel"])).trim();
    return new GitBackend(root, push);
  }

  private resolve(filePath: string): string {
    const full = path.resolve(this.root, ...filePath.split("/"));
    if (path.relative(this.root, full).startsWith("..")) {
      throw new UploadError(`Path escapes the repository: ${filePath}`);
    }
    return full;
  }

  async read(filePath: string): Promise<string | undefined> {
    try {
      return await fs.readFile(this.resolve(filePath), "utf8");
    } catch {
      return undefined;
    }
  }

  async commit(files: FileChange[], message: string): Promise<string | undefined> {
    for (const f of files) {
      const full = this.resolve(f.path);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, f.content);
    }
    const paths = files.map((f) => f.path);
    await git(this.root, ["add", "--", ...paths]);
    // `commit -- <paths>` commits only these files, leaving anything else the user staged alone.
    await git(this.root, ["commit", "-m", message, "--", ...paths]);
    if (this.push) {
      await git(this.root, ["push"]);
    }
    const remote = await git(this.root, ["remote", "get-url", "origin"]).catch(() => "");
    const sha = (await git(this.root, ["rev-parse", "HEAD"])).trim();
    const m = /github\.com[:/](.+?)(?:\.git)?\s*$/.exec(remote);
    return m && this.push ? `https://github.com/${m[1]}/commit/${sha}` : undefined;
  }
}
