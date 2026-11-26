import assert from "node:assert/strict";
import { test } from "node:test";
import { configArgs, initInput, parseLanguageChoices } from "../src/configForm.ts";

const BASE = { language: "cpp", workspace: "C:\\boj", compiler: "C:\\clang++.exe", code: "" };

test("configArgs passes only what changed", () => {
  assert.deepEqual(configArgs(BASE, BASE), []);
  assert.deepEqual(configArgs(BASE, { ...BASE, workspace: "D:\\boj" }), ["config", "--workspace=D:\\boj"]);
  assert.deepEqual(configArgs(BASE, { ...BASE, compiler: "" }), ["config", "--reset-compiler"]);
  assert.deepEqual(configArgs({ ...BASE, code: "code.exe" }, BASE), ["config", "--reset-code"]);
});

test("configArgs keeps a compiler entered along with a new language", () => {
  assert.deepEqual(configArgs(BASE, { ...BASE, language: "c" }), [
    "config",
    "--language=c",
    "--compiler=C:\\clang++.exe",
  ]);
});

test("initInput answers foo init's prompts in order", () => {
  assert.equal(initInput(BASE), "cpp\nC:\\clang++.exe\n\nC:\\boj\n");
});

test("parseLanguageChoices reads the --language values from help", () => {
  const help = "      --language <LANGUAGE>    Default [possible values: c, cpp, aheui]\n      --compiler <COMPILER>\n";
  assert.deepEqual(parseLanguageChoices(help), ["c", "cpp", "aheui"]);
  assert.deepEqual(parseLanguageChoices("no options"), []);
});
