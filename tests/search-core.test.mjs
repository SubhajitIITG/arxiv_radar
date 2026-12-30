import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const req = createRequire(import.meta.url);
const SC = req("../assets/search-core.js");
const { cases } = JSON.parse(readFileSync(new URL("./fixtures/search_cases.json", import.meta.url)));

for (const [q, text, want] of cases)
  test(`search ${JSON.stringify(q)} in ${JSON.stringify(text)} -> ${want}`, () => assert.equal(SC.matches(text, q), want));

test("query and text go through the same normaliser", () => {
  assert.equal(SC.norm("R(D^{(*)})"), SC.norm("R(D*)"));
  assert.equal(SC.norm("$b \\to s$"), SC.norm("b->s"));
});
