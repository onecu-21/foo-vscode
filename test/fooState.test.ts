import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import {
  configDir,
  currentProblem,
  loadConfig,
  loadState,
  parseState,
  problemLanguage,
} from "../src/fooState.ts";

const STATE = `active_url = "https://acmicpc.net/step/1"

[[collections]]
url = "https://acmicpc.net/step/1"
title = "문법 1. 입출력과 사칙연산"
problems = [2557, 1000, 1001]
position = 1

[[collections]]
url = "https://acmicpc.net/workbook/view/42"
title = "Other"
problems = [1008]
position = 0
`;

test("configDir follows foo's lookup order", () => {
  assert.equal(configDir({ FOO_CONFIG_DIR: "/x" }, "linux", "/h"), "/x");
  assert.equal(configDir({ APPDATA: "C:\\A" }, "win32", "C:\\h"), path.join("C:\\A", "foo"));
  assert.equal(configDir({}, "darwin", "/h"), path.join("/h", "Library", "Application Support", "foo"));
  assert.equal(configDir({ XDG_CONFIG_HOME: "/xdg" }, "linux", "/h"), path.join("/xdg", "foo"));
  assert.equal(configDir({}, "linux", "/h"), path.join("/h", ".config", "foo"));
});

test("parseState reads collections and the current problem", () => {
  const s = parseState(STATE);
  assert.equal(s.collections.length, 2);
  assert.equal(s.collections[0].title, "문법 1. 입출력과 사칙연산");
  assert.equal(currentProblem(s), 1000);
});

test("missing files load as empty / undefined", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "foo-vsc-"));
  assert.deepEqual(await loadState(dir), { activeUrl: undefined, collections: [] });
  assert.equal(await loadConfig(dir), undefined);
});

test(".foo-language overrides the default language", async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), "foo-ws-"));
  const config = { language: "cpp", workspace: ws };
  assert.equal(await problemLanguage(config, 1000), "cpp");
  await fs.mkdir(path.join(ws, "1000"));
  await fs.writeFile(path.join(ws, "1000", ".foo-language"), "python\n");
  assert.equal(await problemLanguage(config, 1000), "python");
});
