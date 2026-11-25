import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type ProblemInfo,
  planUpload,
  renamedPath,
  renderDirectory,
  sanitizeSegment,
  templateVars,
  updateIndex,
} from "../src/uploadPlan.ts";

const date = new Date(2026, 10, 26, 15, 30, 0);

const info = (over: Partial<ProblemInfo> = {}): ProblemInfo => ({
  id: 1000,
  title: "A+B",
  lang: "cpp",
  langLabel: "C++",
  sourceName: "main.cpp",
  source: "int main(){}",
  tests: [{ name: "1.in", content: "1 2" }],
  workbook: "문법 1. 입출력과 사칙연산",
  index: 2,
  result: "Accepted",
  date,
  ...over,
});

test("sanitizeSegment removes characters invalid in paths", () => {
  assert.equal(sanitizeSegment('a/b:c*?"<>|d'), "a_b_c______d");
  assert.equal(sanitizeSegment(".."), "_");
  assert.equal(sanitizeSegment("trailing. "), "trailing");
});

test("renderDirectory drops empty segments and sanitizes values", () => {
  const vars = templateVars(info({ workbook: undefined, title: "A/B" }));
  assert.equal(renderDirectory("{workbook}/{id}. {title}", vars), "1000. A_B");
  assert.equal(renderDirectory("{lang}/{index3}_{id}", templateVars(info())), "cpp/002_1000");
  assert.equal(renderDirectory("{unknown}/{id}", vars), "{unknown}/1000");
});

test("title falls back to the problem number", () => {
  assert.equal(templateVars(info({ title: undefined })).title, "1000");
});

test("planUpload honours include and templates", () => {
  const plan = planUpload(info(), {
    directoryTemplate: "{lang}/{id}",
    commitMessageTemplate: "[{langLabel}] BOJ {id}: {title}",
    readmeTemplate: "# {id}\\n{url}",
    include: ["source", "tests", "readme"],
  });
  assert.equal(plan.message, "[C++] BOJ 1000: A+B");
  assert.deepEqual(
    plan.files.map((f) => f.path),
    ["cpp/1000/main.cpp", "cpp/1000/tests/1.in", "cpp/1000/README.md"],
  );
  assert.equal(plan.files[2].content, "# 1000\nhttps://www.acmicpc.net/problem/1000\n");

  const sourceOnly = planUpload(info(), { ...plan, directoryTemplate: "", commitMessageTemplate: "", readmeTemplate: "", include: ["source"] });
  assert.deepEqual(sourceOnly.files.map((f) => f.path), ["main.cpp"]);
});

test("renamedPath adds a timestamp before the extension", () => {
  assert.equal(renamedPath("cpp/1000/main.cpp", date), "cpp/1000/main_2026-11-26_153000.cpp");
  assert.equal(renamedPath("a.b/Makefile", date), "a.b/Makefile_2026-11-26_153000");
});

test("updateIndex creates, replaces and sorts rows", () => {
  const first = updateIndex(undefined, info(), "cpp/1000");
  assert.match(first, /^# Baekjoon solutions\n\n<!-- foo-vscode:index:start -->/);
  assert.match(first, /\| \[1000\]\(https:\/\/www\.acmicpc\.net\/problem\/1000\) \| A\+B \| C\+\+ \| \[main\.cpp\]\(cpp\/1000\/main\.cpp\) \| Accepted \| 2026-11-26 \|/);

  const second = updateIndex(first, info({ id: 999, title: "Z|Y" }), "cpp/999");
  const third = updateIndex(second, info({ result: "Not verified" }), "cpp/1000");
  const rows = third.split("\n").filter((l) => l.startsWith("| ["));
  assert.equal(rows.length, 2);
  assert.match(rows[0], /^\| \[999\].*Z\\\|Y/);
  assert.match(rows[1], /Not verified/);

  const kept = updateIndex("# Mine\n\nIntro text.\n", info(), "x");
  assert.match(kept, /^# Mine\n\nIntro text\.\n\n<!-- foo-vscode:index:start -->/);
});
