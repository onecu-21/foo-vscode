import assert from "node:assert/strict";
import { test } from "node:test";
import { compareOutput, decodeEntities, parseProblemPage } from "../src/judge.ts";

test("lenient ignores trailing spaces, CRLF and trailing blank lines", () => {
  assert.equal(compareOutput("1 2\n3\n", "1 2  \r\n3\r\n\r\n").ok, true);
  const r = compareOutput("1\n2\n", "1\n3\n");
  assert.deepEqual(r, { ok: false, at: 2, expected: "2", actual: "3" });
  assert.equal(compareOutput("1\n2\n", "1\n").at, 2);
  assert.equal(compareOutput("a b", "a  b").ok, false);
});

test("exact keeps whitespace", () => {
  assert.equal(compareOutput("a\n", "a\r\n", "exact").ok, true);
  assert.equal(compareOutput("a\n", "a \n", "exact").ok, false);
});

test("tokens ignores all spacing", () => {
  assert.equal(compareOutput("1 2\n3", "1\n2   3\n\n", "tokens").ok, true);
  assert.equal(compareOutput("1 2", "1 2 3", "tokens").at, 3);
});

test("float uses absolute or relative tolerance", () => {
  assert.equal(compareOutput("0.33333333", "0.3333333333", "float", 1e-6).ok, true);
  assert.equal(compareOutput("1000000", "1000000.5", "float", 1e-6).ok, true);
  assert.equal(compareOutput("0.5", "0.6", "float", 1e-6).ok, false);
  assert.equal(compareOutput("YES 0.5", "NO 0.5", "float").ok, false);
});

test("decodeEntities", () => {
  assert.equal(decodeEntities("a &lt; b &amp;&amp; c &gt; d &#65;&#x42;"), "a < b && c > d AB");
});

test("parseProblemPage reads title and samples from a saved page", () => {
  const html = `<html><span id="problem_title">A+B</span>
    <pre class="sampledata" id="sample-input-1">1 2
</pre><pre class="sampledata" id="sample-output-1">3
</pre>
    <pre class="sampledata" id="sample-input-2">&lt;x&gt;</pre>
    <pre class="sampledata" id="sample-output-2">ok</pre>
    <pre class="sampledata" id="sample-input-3">orphan</pre></html>`;
  const page = parseProblemPage(html);
  assert.equal(page.title, "A+B");
  assert.deepEqual(page.samples, [
    { input: "1 2\n", output: "3\n" },
    { input: "<x>", output: "ok" },
  ]);
});
