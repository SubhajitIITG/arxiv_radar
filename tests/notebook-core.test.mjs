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

test("mergePage: removed slides merge per slide by newer t", () => {
  const local = { blocks: [{ id: "d", type: "deck", t: 1, notes: {}, gone: { 2: { on: true, t: 5 }, 3: { on: false, t: 9 } } }] };
  const remote = { blocks: [{ id: "d", type: "deck", t: 1, notes: {}, gone: { 3: { on: true, t: 4 }, 4: { on: true, t: 1 } } }] };
  const g = NB.mergePage(local, remote).blocks[0].gone;
  assert.equal(g[2].on, true);
  assert.equal(g[3].on, false);
  assert.equal(g[4].on, true);
});

test("pageEntry: notes on removed slides are not searched", () => {
  const e = NB.pageEntry({ id: "p", blocks: [{ type: "deck", note: "", notes: { 1: { md: "kept" }, 2: { md: "dropped 2409.12345" } }, gone: { 2: { on: true, t: 1 } } }] });
  assert.match(e.text, /kept/);
  assert.doesNotMatch(e.text, /dropped/);
  assert.deepEqual(e.papers, []);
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

/* ---- final review fixes ---- */
test("mergePage: a block deleted on one side stays deleted", () => {
  const local = { updated: 9, removed: { b2: 8 }, blocks: [{ id: "b1", type: "text", md: "a", t: 1 }] };
  const remote = { updated: 5, blocks: [{ id: "b1", type: "text", md: "a", t: 1 }, { id: "b2", type: "text", md: "gone", t: 2 }] };
  const m = NB.mergePage(local, remote);
  assert.deepEqual(m.blocks.map((b) => b.id), ["b1"]);
  assert.equal(m.removed.b2, 8);
  // and the tombstone travels the other way too
  const m2 = NB.mergePage(remote, local);
  assert.deepEqual(m2.blocks.map((b) => b.id), ["b1"]);
});

test("mergePage: order follows the newer side", () => {
  const local = { updated: 9, blocks: [{ id: "b2", type: "text", t: 9 }, { id: "b1", type: "text", t: 1 }] };
  const remote = { updated: 5, blocks: [{ id: "b1", type: "text", t: 1 }, { id: "b2", type: "text", t: 1 }, { id: "b3", type: "text", t: 5 }] };
  const ids = NB.mergePage(local, remote).blocks.map((b) => b.id);
  assert.ok(ids.indexOf("b2") < ids.indexOf("b1"), "local reorder kept: " + ids);
  assert.equal(ids.length, 3);
});

test("pickDraft: an older draft is merged, not dropped", () => {
  const server = { id: "p", updated: 9, blocks: [{ id: "b1", type: "text", md: "laptop", t: 9 }, { id: "b2", type: "text", md: "", t: 1 }] };
  const draft = { id: "p", updated: 5, blocks: [{ id: "b1", type: "text", md: "", t: 1 }, { id: "b2", type: "text", md: "phone offline", t: 5 }] };
  const m = NB.pickDraft(server, draft);
  assert.equal(m.blocks[0].md, "laptop");
  assert.equal(m.blocks[1].md, "phone offline");
});

test("pageEntry keeps a longer text for search; search finds words past the snippet", () => {
  const long = "x ".repeat(200) + "leptoquark";
  const e = NB.pageEntry({ id: "p", title: "T", blocks: [{ type: "text", md: long }] });
  assert.ok(e.snippet.length <= 140);
  assert.match(e.text, /leptoquark/);
  assert.ok(e.text.length <= 6000);
  assert.deepEqual(NB.searchIndex([e], "leptoquark"), [e]);
});

/* ---- subpages ---- */
const IDX = [
  { id: "c", title: "DAE 2026", parent: "" }, { id: "t1", title: "Talk A", parent: "c" },
  { id: "t2", title: "Talk B", parent: "c" }, { id: "t3", title: "Plot idea", parent: "t1" }, { id: "x", title: "Other" },
];
test("pageEntry keeps the parent page", () => {
  assert.equal(NB.pageEntry({ id: "t", parent: "c", blocks: [] }).parent, "c");
  assert.equal(NB.pageEntry({ id: "t", blocks: [] }).parent, "");
});
test("childrenOf, pathTo and descendants", () => {
  assert.deepEqual(NB.childrenOf(IDX, "c").map((e) => e.id), ["t1", "t2"]);
  assert.deepEqual(NB.childrenOf(IDX, "").map((e) => e.id), ["c", "x"]);
  assert.deepEqual(NB.pathTo(IDX, "t3").map((e) => e.id), ["c", "t1"]);
  assert.deepEqual(NB.pathTo(IDX, "c"), []);
  assert.deepEqual(NB.descendants(IDX, "c").map((e) => e.id).sort(), ["t1", "t2", "t3"]);
});
test("a page whose parent is gone counts as top level", () => {
  assert.deepEqual(NB.childrenOf([{ id: "o", parent: "deleted" }], "").map((e) => e.id), ["o"]);
});
test("a parent loop does not hang", () => {
  const loop = [{ id: "a", parent: "b" }, { id: "b", parent: "a" }];
  assert.ok(NB.pathTo(loop, "a").length <= 2);
  assert.ok(NB.descendants(loop, "a").length <= 2);
});
