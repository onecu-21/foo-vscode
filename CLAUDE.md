# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

VS Code extension that puts a GUI on [`foo`](https://github.com/onecu-21/foo), a Rust CLI helper for Baekjoon Online Judge (BOJ): an activity-bar tree of workbooks/problems, Start/Before/Next/Add buttons, a status bar item (`2557 · 1/13 · C++`) whose click opens a quick-pick menu, local test cases with verdicts, and uploading solutions to GitHub. Problem pages open in the **system browser** via `vscode.env.openExternal` (new tab if the browser is running, else a new window). An in-VS Code browser was ruled out: BOJ sends `x-frame-options: DENY`, so webviews/Simple Browser can't frame it, and fetching pages ourselves would be scraping.

## Commands

```sh
npm install
npm run typecheck        # tsc --noEmit (no emit; esbuild does the build)
npm test                 # node --test on test/**/*.test.ts (Node's native TS type stripping, Node >= 23.6)
node --test --test-name-pattern "<substring>" "test/**/*.test.ts"   # one test
npm run build            # esbuild -> dist/extension.cjs
npm run watch
npm run package          # typecheck + production build + vsce -> .vsix
```

Releases go through `.github/workflows/publish.yml` (Marketplace Trusted Publishing as publisher `AndrewKim`): bump `version`, then push a matching `v<version>` tag. The publisher's policy names the workflow file.

F5 (`.vscode/launch.json`) runs `npm: build` and launches an Extension Development Host.

## Architecture

- **`src/fooState.ts`**: read-only parsing of foo's `config.toml`/`state.toml` (via `smol-toml`) plus helpers (`currentProblem`, `problemDir`, `.foo-language` lookup). `configDir()` mirrors foo's `store.rs` lookup order (`FOO_CONFIG_DIR`, then the per-OS dir). It must not import `vscode`, so it stays testable with plain `node --test`.
- **`src/fooCli.ts`**: `runFoo(args)` always runs `foo --no-launch …`. The extension opens the browser and folder itself, so foo must not also launch `code` or a browser.
- **`src/extension.ts`**: commands, the status bar, and a `FileSystemWatcher` on the config dir's `*.toml` that refreshes the tree whenever foo (CLI or extension) changes state. `navigate()` runs a position-changing foo command, re-reads state, and calls `openWorkspace()`. That opens the browser **first** and then `vscode.openFolder` on `<workspace>/<id>`, because opening the folder in the current window reloads the extension host.
- **`src/workbookTree.ts`**: `TreeDataProvider`. Clicking a problem in a non-active workbook first runs `foo remember <url>` to activate it, then `foo start <index+1>`. Icons reflect `StatusStore`.
- **Local tests** (`testRunner.ts`, pure compare/sample parsing in `judge.ts`): cases are `<problem>/<foo.test.directory>/<name>.in` + `.out`/`.ans`. Each case spawns `foo __run` (the same build+run as F5) in the problem folder with the input piped to stdin. It **rebuilds per case**, so the timeout includes build time. foo's build output goes to stderr, so stdout is the program's output only. A timeout kills the whole process tree (`taskkill /T` on Windows, process group elsewhere), because foo spawns the solution as a child. Verdicts are AC/WA/TLE/ERR. ERR covers both compile and runtime errors, since foo's message is the only signal. "Accepted on BOJ" is a manual toggle: we can't check BOJ.
- **Samples import** parses a problem page the user saved (`pre#sample-input-N` / `#sample-output-N`, `#problem_title`) with regexes. Same no-fetch rule as workbook import.
- **`problemStatus.ts`**: per-problem test result, solved flag, title, and upload info, kept in `globalState`. Nothing is written into problem folders (they may be uploaded) or into foo's TOML files.
- **GitHub upload**: `uploadPlan.ts` (pure) renders `foo.github.*Template` settings into files, a commit message, and the root-README index table between `<!-- foo-vscode:index:start/end -->` markers. `github.ts` has two `Backend`s:
  - `ApiBackend` uses VS Code's `github` auth session (scope `repo`) and commits all files in one commit with the Git Data API (tree, then commit, then ref). An empty repo has no ref, so it falls back to the Contents API (one commit per file) until the first commit exists.
  - `GitBackend` writes into `foo.github.localPath` and runs `git commit -- <paths>` so other staged changes are untouched, then optionally pushes.
  - `problemCommands.ts` drops unchanged files before committing and applies `onExisting` only to the source file.

Rules:
- **State is read from TOML, never parsed from foo's stdout.** The installed foo 0.1.0 prints Korean only and has no `--lang` flag (newer foo has `--lang`/`FOO_LANG`). **Never write `state.toml`/`config.toml` directly.** foo validates them with `deny_unknown_fields` and invariant checks. All mutations go through the CLI.
- ESM source (`"type": "module"`, `.ts` import extensions, `erasableSyntaxOnly`) bundled to CJS `dist/extension.cjs`. Keep syntax erasable (no enums or parameter properties) so `node --test` can run the TS directly.
- Localization: contribution strings live in `package.nls.json`/`package.nls.ko.json`. Runtime strings use `vscode.l10n.t("English")` with Korean in `l10n/bundle.l10n.ko.json`, and the keys must match the English text exactly. Keep both languages in sync, including `README.md` and `README.ko-KR.md`.
- Pure modules (`fooState.ts`, `judge.ts`, `uploadPlan.ts`) must not import `vscode`. Tests import them directly.

## Constraints inherited from `foo`

- **No network access to BOJ.** BOJ prohibits scraping. Never fetch or proxy BOJ pages, and don't add login or cookie handling. Workbooks come from user-saved HTML (`foo remember <URL> --html <file>`) or `--title`/`--problems`.
- Out of scope upstream: login, auto-submit, collecting solutions, AI solving, test-case generation.
- MSVC is intentionally rejected for C/C++ (`HeresyError`). Don't work around it.
- foo CLI surface used here: `remember`, `start [index]` (1-based), `next`, `before`, `open <id>`, `config`, `init` (the settings panel answers its prompts over stdin in the order language, compiler, VS Code, workspace; `configForm.ts`), all with `--no-launch`, plus the hidden `__run` (cwd = problem folder) for tests. Problem folders are `<workspace>/<id>/` with `.vscode/`, `main.<ext>`, and `.foo-language`.
