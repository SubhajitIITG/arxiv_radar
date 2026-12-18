import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const NB = createRequire(import.meta.url)("../assets/notebook-core.js");

test("renderMd: headings, bold, escaping", () => {
  const h = NB.renderMd("# A\n**b** <x>");
  assert.match(h, /<h3>A<\/h3>/);
  assert.match(h, /<b>b<\/b>/);
  assert.match(h, /&lt;x&gt;/);
});

test("renderMd: keeps LaTeX text for KaTeX, escaped", () => {
  assert.match(NB.renderMd("$a<b$"), /\$a&lt;b\$/);
});

test("renderMd: lists and links", () => {
  const h = NB.renderMd("- one\n- two\n\n[site](https://example.org)");
  assert.match(h, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(h, /<a href="https:\/\/example.org"[^>]*>site<\/a>/);
});

test("renderMd: no javascript: links", () => {
  assert.doesNotMatch(NB.renderMd("[x](javascript:alert(1))"), /href="javascript/);
});

test("arxivIds: new, versioned and old-style ids; rejects impossible YYMM", () => {
  assert.deepEqual(NB.arxivIds("see arXiv:2409.12345 and 2612.26757v2, not 1234.5678 or 2013.00001; hep-ph/9901234"),
    ["2409.12345", "2612.26757", "hep-ph/9901234"]);
});

test("linkArxiv wraps ids in arXiv links", () => {
  assert.match(NB.linkArxiv("<p>see 2409.12345</p>"), /<a href="https:\/\/arxiv.org\/abs\/2409.12345"[^>]*>2409.12345<\/a>/);
});

test("mergePage: newer block wins, remote-only kept, local-only appended", () => {
  const local = { id: "p", updated: 3, blocks: [{ id: "b1", type: "text", md: "L", t: 2 }, { id: "b3", type: "text", md: "new", t: 3 }] };
  const remote = { id: "p", updated: 2, blocks: [{ id: "b1", type: "text", md: "R", t: 1 }, { id: "b2", type: "text", md: "other", t: 1 }] };
  const m = NB.mergePage(local, remote);
  assert.deepEqual(m.blocks.map((b) => b.id), ["b1", "b2", "b3"]);
  assert.equal(m.blocks[0].md, "L");
});

test("mergePage: deck notes merge per slide by newer t", () => {
  const local = { blocks: [{ id: "d", type: "deck", t: 1, notes: { 3: { md: "x", t: 5 } } }] };
  const remote = { blocks: [{ id: "d", type: "deck", t: 1, notes: { 3: { md: "y", t: 9 }, 4: { md: "z", t: 1 } } }] };
  const n = NB.mergePage(local, remote).blocks[0].notes;
  assert.equal(n[3].md, "y");
  assert.equal(n[4].md, "z");
});

test("pickDraft: newer draft wins", () => {
  assert.equal(NB.pickDraft({ updated: 5, x: "s" }, { updated: 7, x: "d" }).x, "d");
  assert.equal(NB.pickDraft({ updated: 7, x: "s" }, { updated: 5, x: "d" }).x, "s");
  assert.equal(NB.pickDraft(null, { updated: 1, x: "d" }).x, "d");
});

test("pageEntry: papers and snippet from blocks", () => {
  const e = NB.pageEntry({ id: "p", title: "T", date: "2026-12-18", labels: ["BESIII"], updated: 9,
    blocks: [{ type: "text", md: "charm CPV arXiv:2409.12345" }, { type: "deck", note: "", notes: { 2: { md: "cf 2612.26757" } } }] });
  assert.deepEqual(e.papers, ["2409.12345", "2612.26757"]);
  assert.match(e.snippet, /^charm CPV/);
  assert.ok(e.snippet.length <= 140);
});

test("searchIndex: all words must match across title, labels, snippet", () => {
  const es = [{ title: "Talk", labels: ["BESIII"], snippet: "charm" }, { title: "Other", labels: [], snippet: "charm" }];
  assert.deepEqual(NB.searchIndex(es, "BES charm"), [es[0]]);
  assert.equal(NB.searchIndex(es, "").length, 2);
});

test("newId: prefix, date and suffix", () => {
  assert.match(NB.newId("pg"), /^pg-\d{8}-[0-9a-z]{6}$/);
});

test("renderMd: bold and italic may wrap an equation", () => {
  assert.match(NB.renderMd("**$B\\to K$ bounds**"), /<b>\$B\\to K\$ bounds<\/b>/);
  assert.match(NB.renderMd("*see $x$*"), /<i>see \$x\$<\/i>/);
});

test("renderMd: stars inside an equation are left alone", () => {
  assert.match(NB.renderMd("$a*b*c$"), /\$a\*b\*c\$/);
});
