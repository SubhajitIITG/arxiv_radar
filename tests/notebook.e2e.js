// End-to-end tests for the Notebook, against an in-memory fake of the GitHub Contents API.
// Run: node tests/notebook.e2e.js [filter]
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");

const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/json", ".pdf": "application/pdf" };
function serve() {
  return new Promise((res) => {
    const s = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(rsp);
    }).listen(0, () => res(s));
  });
}

/* ---- fake private repo ---- */
class FakeRepo {
  constructor() { this.files = new Map(); this.fail = new Map(); this.requests = []; }
  put(p, buf) { const sha = crypto.createHash("sha1").update(buf).update(String(Math.random())).digest("hex"); this.files.set(p, { buf, sha }); return sha; }
  json(p) { const f = this.files.get(p); return f ? JSON.parse(f.buf.toString()) : null; }
  setJson(p, o) { return this.put(p, Buffer.from(JSON.stringify(o))); }
  has(p) { return this.files.has(p); }
  list(prefix) { return [...this.files.keys()].filter((k) => k.startsWith(prefix)); }
  async handle(route) {
    const req = route.request(), url = new URL(req.url()), m = url.pathname.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/);
    this.requests.push(req.method() + " " + url.pathname);
    if (url.pathname === "/user") return route.fulfill({ json: { login: "SubhajitIITG" } });
    if (!m) return route.fulfill({ status: 404, json: { message: "Not Found" } });
    const p = decodeURIComponent(m[1]);
    const f = this.fail.get(p);
    if (f && f.n > 0 && (!f.method || f.method === req.method())) { f.n--; return route.fulfill({ status: f.status, json: { message: "fail" } }); }
    if (req.method() === "GET") {
      const file = this.files.get(p);
      if (!file) return route.fulfill({ status: 404, json: { message: "Not Found" } });
      if ((req.headers()["accept"] || "").includes("raw")) return route.fulfill({ status: 200, body: file.buf, headers: { "Content-Type": "application/octet-stream" } });
      return route.fulfill({ json: { content: file.buf.toString("base64"), sha: file.sha, size: file.buf.length } });
    }
    if (req.method() === "PUT") {
      const body = JSON.parse(req.postData()), cur = this.files.get(p);
      if (cur && body.sha !== cur.sha) return route.fulfill({ status: cur && !body.sha ? 422 : 409, json: { message: "sha mismatch" } });
      const sha = this.put(p, Buffer.from(body.content, "base64"));
      return route.fulfill({ status: 200, json: { content: { sha, path: p } } });
    }
    if (req.method() === "DELETE") { this.files.delete(p); return route.fulfill({ json: {} }); }
    return route.fulfill({ status: 405, json: {} });
  }
}

async function open(browser, base, { admin = true, hash = "#today", width = 1280, repo = new FakeRepo() } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route("https://api.github.com/**", (r) => repo.handle(r));
  if (admin) await ctx.addInitScript(() => { try { localStorage.setItem("ar-admin", JSON.stringify({ token: "test-token", login: "SubhajitIITG" })); } catch {} });
  const page = await ctx.newPage(); const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/index.html" + hash);
  await page.waitForFunction(() => typeof window.nbSavePage === "function", null, { timeout: 15000 });
  return { ctx, page, repo, errors };
}
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
function assert(c, msg) { if (!c) throw new Error(msg); }

const TESTS = [];
const test = (name, fn) => TESTS.push({ name, fn });
const P = (id) => `private/notebook/pages/${id}.json`;

/* ================= Task 2: storage ================= */
test("save survives offline", async (b, base) => {
  const { ctx, page, repo } = await open(b, base);
  repo.setJson(P("pg-1"), { id: "pg-1", title: "T", updated: 1, blocks: [{ id: "b1", type: "text", md: "one", t: 1 }] });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-1"); });
  await ctx.setOffline(true);
  await page.evaluate(() => { _pg.blocks[0].md = "typed offline"; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg); });
  await page.waitForTimeout(2200);
  assert((await page.evaluate(() => NBS.status)) === "Offline — will save", "status should be offline, got " + (await page.evaluate(() => NBS.status)));
  assert(await page.evaluate(() => !!localStorage.getItem("ar-nb-draft-pg-1")), "draft kept");
  await ctx.setOffline(false);
  assert(await until(async () => (await page.evaluate(() => NBS.status)) === "Saved"), "saved after reconnect");
  assert(repo.json(P("pg-1")).blocks[0].md === "typed offline", "text in repo");
  assert(await page.evaluate(() => !localStorage.getItem("ar-nb-draft-pg-1")), "draft removed");
  assert(repo.json("private/notebook/index.json").pages.some((e) => e.id === "pg-1"), "index updated");
  await ctx.close();
});

test("draft from an earlier session wins over older server copy", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-2"), { id: "pg-2", title: "T", updated: 1, blocks: [{ id: "b1", type: "text", md: "server", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(() => localStorage.setItem("ar-nb-draft-pg-2", JSON.stringify({ id: "pg-2", title: "T", updated: 99, blocks: [{ id: "b1", type: "text", md: "draft", t: 99 }] })));
  const md = await page.evaluate(async () => (await nbLoadPage("pg-2")).blocks[0].md);
  assert(md === "draft", "draft should win, got " + md);
  assert(await until(() => repo.json(P("pg-2")).blocks[0].md === "draft"), "draft re-saved");
  await ctx.close();
});

test("conflict merges", async (b, base) => {
  const { ctx, page, repo } = await open(b, base);
  repo.setJson(P("pg-3"), { id: "pg-3", title: "T", updated: 1, blocks: [{ id: "b1", type: "text", md: "a", t: 1 }, { id: "b2", type: "text", md: "b", t: 1 }] });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-3"); });
  repo.setJson(P("pg-3"), { id: "pg-3", title: "T", updated: 5, blocks: [{ id: "b1", type: "text", md: "a", t: 1 }, { id: "b2", type: "text", md: "other device", t: 5 }] });
  await page.evaluate(async () => { _pg.blocks[0].md = "this device"; _pg.blocks[0].t = Date.now(); await nbSavePage(_pg); });
  const saved = repo.json(P("pg-3"));
  assert(saved.blocks[0].md === "this device" && saved.blocks[1].md === "other device", "both edits kept: " + JSON.stringify(saved.blocks));
  await ctx.close();
});

test("failed image retries", async (b, base) => {
  const { page, repo, ctx } = await open(b, base);
  repo.fail.set("private/notebook/img/pg-4/b1.webp", { n: 1, status: 500, method: "PUT" });
  await page.evaluate(async () => { const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" }); await nbUploadImage("notebook/img/pg-4/b1.webp", blob); });
  assert((await page.evaluate(() => nbPendingCount())) === 1, "one pending");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  assert(await until(() => repo.has("private/notebook/img/pg-4/b1.webp")), "uploaded on retry");
  assert(await until(async () => (await page.evaluate(() => nbPendingCount())) === 0), "pending cleared");
  await ctx.close();
});

/* ================= runner ================= */
(async () => {
  const filter = process.argv[2] || "";
  const server = await serve(), base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  let pass = 0, fail = 0;
  for (const t of TESTS.filter((t) => t.name.includes(filter))) {
    try { await t.fn(browser, base); pass++; console.log("ok   " + t.name); }
    catch (e) { fail++; console.log("FAIL " + t.name + "\n     " + e.message.split("\n")[0]); }
  }
  await browser.close(); server.close();
  console.log(`# pass ${pass} fail ${fail}`);
  process.exit(fail ? 1 : 0);
})();
module.exports = { FakeRepo };
