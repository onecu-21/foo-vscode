# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

VS Code extension that puts a GUI on [`foo`](https://github.com/onecu-21/foo), a Rust CLI helper for Baekjoon Online Judge (BOJ): an activity-bar tree of workbooks/problems, Start/Before/Next/Add buttons, and a status bar item (`2557 · 1/13 · C++`) whose click opens a quick-pick menu. Problem pages open in the **system browser** via `vscode.env.openExternal` (new tab if the browser is running, else a new window). An in-VS Code browser was ruled out: BOJ sends `x-frame-options: DENY`, so webviews/Simple Browser can't frame it, and fetching pages ourselves would be scraping.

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

F5 (`.vscode/launch.json`) runs `npm: build` and launches an Extension Development Host.

## Architecture

- **`src/fooState.ts`**: read-only parsing of foo's `config.toml`/`state.toml` (via `smol-toml`) plus helpers (`currentProblem`, `problemDir`, `.foo-language` lookup). `configDir()` mirrors foo's `store.rs` lookup order (`FOO_CONFIG_DIR`, then the per-OS dir). It must not import `vscode`, so it stays testable with plain `node --test`.
- **`src/fooCli.ts`**: `runFoo(args)` always runs `foo --no-launch …`. The extension opens the browser and folder itself, so foo must not also launch `code` or a browser.
- **`src/extension.ts`**: commands, the status bar, and a `FileSystemWatcher` on the config dir's `*.toml` that refreshes the tree whenever foo (CLI or extension) changes state. `navigate()` runs a position-changing foo command, re-reads state, and calls `openWorkspace()`. That opens the browser **first** and then `vscode.openFolder` on `<workspace>/<id>`, because opening the folder in the current window reloads the extension host.
- **`src/workbookTree.ts`**: `TreeDataProvider`. Clicking a problem in a non-active workbook first runs `foo remember <url>` to activate it, then `foo start <index+1>`.

Rules:
- **State is read from TOML, never parsed from foo's stdout.** The installed foo 0.1.0 prints Korean only and has no `--lang` flag (newer foo has `--lang`/`FOO_LANG`). **Never write `state.toml`/`config.toml` directly.** foo validates them with `deny_unknown_fields` and invariant checks. All mutations go through the CLI.
- ESM source (`"type": "module"`, `.ts` import extensions, `erasableSyntaxOnly`) bundled to CJS `dist/extension.cjs`. Keep syntax erasable (no enums or parameter properties) so `node --test` can run the TS directly.
- Localization: contribution strings live in `package.nls.json`/`package.nls.ko.json`. Runtime strings use `vscode.l10n.t("English")` with Korean in `l10n/bundle.l10n.ko.json`, and the keys must match the English text exactly. Keep both languages in sync.

## Constraints inherited from `foo`

- **No network access to BOJ.** BOJ prohibits scraping. Never fetch or proxy BOJ pages, and don't add login or cookie handling. Workbooks come from user-saved HTML (`foo remember <URL> --html <file>`) or `--title`/`--problems`.
- Out of scope upstream: login, auto-submit, collecting solutions, AI solving, test-case generation.
- MSVC is intentionally rejected for C/C++ (`HeresyError`). Don't work around it.
- foo CLI surface used here: `remember`, `start [index]` (1-based), `next`, `before`, `open <id>`, all with `--no-launch`. Problem folders are `<workspace>/<id>/` with `.vscode/`, `main.<ext>`, and `.foo-language`.
