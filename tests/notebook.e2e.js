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
  constructor() { this.files = new Map(); this.fail = new Map(); this.requests = []; this.statuses = []; this.delay = 0; this.slides = false; }
  put(p, buf) { const sha = crypto.createHash("sha1").update(buf).update(String(Math.random())).digest("hex"); this.files.set(p, { buf, sha }); return sha; }
  json(p) { const f = this.files.get(p); return f ? JSON.parse(f.buf.toString()) : null; }
  setJson(p, o) { return this.put(p, Buffer.from(JSON.stringify(o))); }
  has(p) { return this.files.has(p); }
  list(prefix) { return [...this.files.keys()].filter((k) => k.startsWith(prefix)); }
  async handle(real) {
    if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
    if (this.offline) { this.statuses.push("offline"); return real.abort("internetdisconnected"); } // a mocked route ignores setOffline
    const route = { request: () => real.request(), fulfill: (o) => { this.statuses.push(real.request().method() + " " + (o.status || 200)); return real.fulfill(o); } };
    const req = route.request(), url = new URL(req.url()), m = url.pathname.match(/^\/repos\/[^/]+\/([^/]+)\/contents\/(.+)$/);
    this.requests.push(req.method() + " " + url.pathname);
    if (url.pathname === "/user") return route.fulfill({ json: { login: "SubhajitIITG" } });
    const rm = url.pathname.match(/^\/repos\/[^/]+\/([^/]+)$/);
    if (rm && rm[1] === "arxiv_radar_slides") return this.slides ? route.fulfill({ json: { size: 52000 } }) : route.fulfill({ status: 404, json: { message: "Not Found" } });
    if (rm) return route.fulfill({ json: { size: 20036 } });
    if (!m) return route.fulfill({ status: 404, json: { message: "Not Found" } });
    if (m[1] === "arxiv_radar_slides" && !this.slides) return route.fulfill({ status: 404, json: { message: "Not Found" } });
    const S = m[1] === "arxiv_radar_slides" ? "S:" : "";
    const p = S + decodeURIComponent(m[2]);
    const f = this.fail.get(p);
    if (f && f.n > 0 && (!f.method || f.method === req.method())) { f.n--; return route.fulfill({ status: f.status, headers: f.headers || {}, json: { message: "fail" } }); }
    if (req.method() === "GET") {
      const file = this.files.get(p);
      if (!file) { // a folder: list its files like GitHub does
        const kids = this.list(p + "/").filter((k) => !k.slice(p.length + 1).includes("/"));
        if (kids.length) return route.fulfill({ json: kids.map((k) => ({ type: "file", path: k.replace(/^S:/, ""), sha: this.files.get(k).sha, name: k.split("/").pop() })) });
        return route.fulfill({ status: 404, json: { message: "Not Found" } });
      }
      if ((req.headers()["accept"] || "").includes("raw")) return route.fulfill({ status: 200, body: file.buf, headers: { "Content-Type": "application/octet-stream" } });
      return route.fulfill({ json: { content: file.buf.toString("base64"), sha: file.sha, size: file.buf.length } });
    }
    if (req.method() === "PUT") {
      const body = JSON.parse(req.postData()), cur = this.files.get(p);
      if (cur && body.sha !== cur.sha) return route.fulfill({ status: cur && !body.sha ? 422 : 409, json: { message: "sha mismatch" } });
      const sha = this.put(p, Buffer.from(body.content, "base64"));
      return route.fulfill({ status: 200, json: { content: { sha, path: p.replace(/^S:/, "") } } });
    }
    if (req.method() === "DELETE") {
      const cur = this.files.get(p); if (!cur) return route.fulfill({ status: 404, json: { message: "Not Found" } });
      if (JSON.parse(req.postData() || "{}").sha !== cur.sha) return route.fulfill({ status: 409, json: { message: "sha mismatch" } });
      this.files.delete(p); return route.fulfill({ json: {} }); }
    return route.fulfill({ status: 405, json: {} });
  }
}

async function open(browser, base, { admin = true, hash = "#today", width = 1280, repo = new FakeRepo() } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route("https://api.github.com/**", (r) => repo.handle(r));
  if (admin) await ctx.addInitScript(() => { try { localStorage.setItem("ar-admin", JSON.stringify({ token: "test-token", login: "SubhajitIITG" })); } catch {} });
  const page = await ctx.newPage(); const errors = [];
  page.on("pageerror", (e) => errors.push(e.message)); LAST.errors = errors;
  await page.goto(base + "/index.html" + hash);
  await page.waitForFunction(() => typeof window.nbSavePage === "function", null, { timeout: 15000 });
  await page.evaluate(() => { NBS.minGap = 0; }); // the spacing test turns it back on
  return { ctx, page, repo, errors };
}
const until = async (fn, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 150)); } return false; };
function assert(c, msg) { if (!c) throw new Error(msg); }

const TESTS = []; const LAST = { errors: [] };
const test = (name, fn) => TESTS.push({ name, fn });
const P = (id) => `private/notebook/pages/${id}.json`;

/* ================= Task 2: storage ================= */
test("save survives offline", async (b, base) => {
  const { ctx, page, repo } = await open(b, base);
  repo.setJson(P("pg-1"), { id: "pg-1", title: "T", updated: 1, blocks: [{ id: "b1", type: "text", md: "one", t: 1 }] });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-1"); });
  await ctx.setOffline(true); repo.offline = true;
  await page.evaluate(() => { _pg.blocks[0].md = "typed offline"; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg); });
  await page.waitForTimeout(2200);
  assert((await page.evaluate(() => NBS.status)) === "Offline — will save", "status should be offline, got " + (await page.evaluate(() => NBS.status)));
  assert(await page.evaluate(() => !!localStorage.getItem("ar-nb-draft-pg-1")), "draft kept");
  await ctx.setOffline(false); repo.offline = false;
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

/* ================= Task 3: pages, text and photo blocks ================= */
async function newPage(page, title) {
  await page.click("[data-nb=new]");
  await page.waitForSelector("#nbTitle");
  await page.fill("#nbTitle", title);
  await page.dispatchEvent("#nbTitle", "input");
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAACgAAAAeCAIAAADRv8uKAAAALElEQVR4nO3NQREAAAQAMOTS/8RSwc9nK7Cc7vhQL6tYLBaLxWKxWCwWi08WcDsBfKVC1zcAAAAASUVORK5CYII=", "base64");

test("logged out: notebook asks for the key and reads nothing private", async (b, base) => {
  const ctx = await b.newContext(); const repo = new FakeRepo();
  await ctx.route("https://api.github.com/**", (r) => repo.handle(r));
  const page = await ctx.newPage(); await page.goto(base + "/index.html#notebook");
  await page.waitForFunction(() => document.querySelector("#v-admin") && !document.querySelector("#v-admin").hidden, null, { timeout: 15000 });
  assert(!repo.requests.some((r) => r.includes("notebook")), "no notebook requests: " + repo.requests.join(", "));
  assert(await page.evaluate(() => !document.querySelector('.rail a[data-tab="notebook"]') || getComputedStyle(document.querySelector('.rail a[data-tab="notebook"]')).display === "none"), "nav link hidden");
  await ctx.close();
});

test("text block renders LaTeX and links arXiv ids; index lists the paper", async (b, base) => {
  const { ctx, page, repo, errors } = await open(b, base, { hash: "#notebook" });
  await page.waitForSelector("[data-nb=new]");
  await newPage(page, "Moriond EW 2027");
  await page.click("[data-nb=add-text]");
  await page.fill(".nb-block:last-child textarea", "Check $C_9$ vs arXiv:2409.12345");
  await page.dispatchEvent(".nb-block:last-child textarea", "input");
  await page.click("#nbTitle"); // blur the note
  await page.waitForSelector(".nb-block:last-child .nb-md .katex");
  assert(await page.$('.nb-block:last-child .nb-md a[href="https://arxiv.org/abs/2409.12345"]'), "arXiv link");
  assert(await until(() => { const i = repo.json("private/notebook/index.json"); return i && i.pages.some((e) => e.title === "Moriond EW 2027" && e.papers.includes("2409.12345")); }), "index entry");
  assert(!errors.length, "page errors: " + errors.join("; "));
  await ctx.close();
});

test("pasted screenshot becomes a slide stored as WebP", async (b, base) => {
  const { ctx, page, repo } = await open(b, base, { hash: "#notebook" });
  await page.waitForSelector("[data-nb=new]");
  await newPage(page, "Paste test");
  await page.evaluate((b64) => {
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), file = new File([bin], "shot.png", { type: "image/png" });
    const dt = new DataTransfer(); dt.items.add(file);
    document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true }));
  }, PNG.toString("base64"));
  await page.waitForSelector('.nb-slide img[src^="blob:"]');
  assert(await until(() => repo.list("private/notebook/img/").some((k) => k.endsWith(".webp"))), "webp uploaded");
  await ctx.close();
});

test("photo input offers camera and saved screenshots on phones", async (b, base) => {
  const { ctx, page } = await open(b, base, { hash: "#notebook" });
  await page.waitForSelector("[data-nb=new]"); await newPage(page, "Cam");
  const a = await page.$eval("#nbPhoto", (i) => [i.accept, i.getAttribute("capture")]);
  assert(a[0] === "image/*" && a[1] === null, "camera or gallery, not camera only: " + a);
  await ctx.close();
});

test("Drive link slide shows the Drive preview", async (b, base) => {
  const { ctx, page } = await open(b, base, { hash: "#notebook" });
  await page.waitForSelector("[data-nb=new]"); await newPage(page, "Drive");
  await page.click("[data-nb=add-link]");
  await page.fill(".nb-link-in", "https://drive.google.com/file/d/ABC/view?usp=sharing");
  await page.press(".nb-link-in", "Enter");
  await page.waitForSelector('iframe[src="https://drive.google.com/file/d/ABC/preview"]');
  await ctx.close();
});

test("search finds pages by title", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson("private/notebook/index.json", { pages: [{ id: "pg-a", title: "Moriond EW 2027", date: "2027-03-20", labels: ["conference"], snippet: "R_K", papers: [] }] });
  const { ctx, page } = await open(b, base, { hash: "#notebook", repo });
  await page.waitForSelector("#nbSearch");
  await page.fill("#nbSearch", "moriond"); await page.dispatchEvent("#nbSearch", "input");
  await page.waitForSelector('.nb-item[data-id="pg-a"]');
  await page.fill("#nbSearch", "nothing"); await page.dispatchEvent("#nbSearch", "input");
  await page.waitForFunction(() => document.querySelector("#v-notebook").textContent.includes("No pages match"));
  await ctx.close();
});

test("phone width: no sideways scrolling", async (b, base) => {
  const { ctx, page } = await open(b, base, { hash: "#notebook", width: 390 });
  await page.waitForSelector("[data-nb=new]"); await newPage(page, "Phone");
  await page.click("[data-nb=add-text]");
  assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= 390, "no overflow");
  await ctx.close();
});

/* ================= Task 4: slide decks ================= */
const PDF3 = path.join(__dirname, "fixtures", "three-pages.pdf");
const D = (deck, f) => `private/notebook/decks/${deck}/${f}`;
async function deckPage(b, base, opts = {}) {
  const o = await open(b, base, { hash: "#notebook", ...opts });
  await o.page.waitForSelector("[data-nb=new]"); await newPage(o.page, "Talk");
  await o.page.evaluate(() => { NBS.pollMs = 400; });
  await o.page.click("[data-nb=add-deck]");
  await o.page.waitForSelector(".nb-deck-file", { state: "attached" });
  return o;
}
const deckId = (page) => page.$eval(".nb-deck", (e) => e.dataset.deck);

test("uploaded PDF becomes slides with notes beside them", async (b, base) => {
  const { ctx, page, repo } = await deckPage(b, base);
  await page.setInputFiles(".nb-deck-file", PDF3);
  await page.waitForFunction(() => /3 of 3/.test(document.querySelector(".nb-progress")?.textContent || "") || document.querySelectorAll(".slide-row").length === 3, null, { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 3, null, { timeout: 30000 });
  const dk = await deckId(page);
  for (const f of ["p001.webp", "p002.webp", "p003.webp", "source.pdf"]) assert(repo.has(D(dk, f)), "missing " + f);
  assert(repo.json(D(dk, "meta.json")).status === "ready" && repo.json(D(dk, "meta.json")).pages === 3, "meta ready");
  await ctx.close();
});

test("PDF over 25 MB: slides kept, original not stored", async (b, base) => {
  const big = path.join(require("os").tmpdir(), "nb-big.pdf");
  fs.writeFileSync(big, Buffer.concat([fs.readFileSync(PDF3), Buffer.from("\n%"), Buffer.alloc(26 * 1024 * 1024, 32)]));
  const { ctx, page, repo } = await deckPage(b, base);
  await page.setInputFiles(".nb-deck-file", big);
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 3, null, { timeout: 60000 });
  const dk = await deckId(page);
  assert(repo.has(D(dk, "p003.webp")) && !repo.has(D(dk, "source.pdf")), "pages yes, source no");
  await ctx.close();
});

test("hide slides without notes", async (b, base) => {
  const { ctx, page } = await deckPage(b, base);
  await page.setInputFiles(".nb-deck-file", PDF3);
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 3, null, { timeout: 30000 });
  await page.click(".slide-row:nth-child(2) .nb-md");
  await page.fill(".slide-row:nth-child(2) textarea", "Important plot");
  await page.dispatchEvent(".slide-row:nth-child(2) textarea", "input");
  await page.click("#nbTitle");
  await page.check(".nb-hide");
  assert((await page.$$eval(".slide-row", (rs) => rs.filter((r) => !r.hidden && r.offsetParent).length)) === 1, "one row visible");
  await ctx.close();
});

test("link deck: queued, then slides appear without reload", async (b, base) => {
  const { ctx, page, repo } = await deckPage(b, base);
  await page.fill(".nb-deck-link", "https://indico.cern.ch/event/1/contributions/2/attachments/3/4/slides.pdf");
  await page.press(".nb-deck-link", "Enter");
  const dk = await deckId(page);
  assert(await until(() => repo.has(`private/notebook/queue/${dk}.json`)), "queue file written");
  assert(repo.json(`private/notebook/queue/${dk}.json`).url.includes("indico"), "queue has url");
  await page.waitForSelector(".nb-deck-wait");
  const png = fs.readFileSync(PDF3); // any bytes work as an image stand-in for the row count
  repo.put(D(dk, "p001.webp"), png); repo.put(D(dk, "p002.webp"), png);
  repo.setJson(D(dk, "meta.json"), { source: "x", title: "slides.pdf", pages: 2, status: "ready" });
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 2, null, { timeout: 10000 });
  await ctx.close();
});

test("failed link deck explains why and offers upload", async (b, base) => {
  const { ctx, page, repo } = await deckPage(b, base);
  await page.fill(".nb-deck-link", "https://indico.cern.ch/event/9/"); await page.press(".nb-deck-link", "Enter");
  const dk = await deckId(page);
  await until(() => repo.has(D(dk, "meta.json")));
  repo.setJson(D(dk, "meta.json"), { source: "x", status: "failed", reason: "This talk needs an Indico login" });
  await page.waitForFunction(() => document.querySelector(".nb-deck")?.textContent.includes("This talk needs an Indico login"), null, { timeout: 10000 });
  assert(await page.$(".nb-deck .nb-deck-file"), "upload offered");
  assert((await page.textContent(".nb-deck")).includes("Upload the PDF instead"), "button text");
  await ctx.close();
});

test("slide and note side by side on a laptop, stacked on a phone", async (b, base) => {
  for (const [w, cols] of [[1280, 2], [390, 1]]) {
    const { ctx, page } = await deckPage(b, base, { width: w });
    await page.setInputFiles(".nb-deck-file", PDF3);
    await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 3, null, { timeout: 30000 });
    const n = await page.$eval(".slide-row", (r) => getComputedStyle(r).gridTemplateColumns.split(" ").length);
    assert(n === cols, `width ${w}: ${n} columns`);
    await ctx.close();
  }
});

/* ================= Task 6: badge on papers ================= */
test("papers mentioned in your notes show a badge", async (b, base) => {
  const repo = new FakeRepo();
  const id = "2612.29088";
  repo.setJson("private/notebook/index.json", { pages: [{ id: "pg-z", title: "Ideas", date: "2026-12-18", labels: [], snippet: "", papers: [id] }] });
  const { ctx, page } = await open(b, base, { hash: "#today", repo });
  await page.waitForSelector(`.p[data-id="${id}"]`, { timeout: 30000 });
  await page.waitForSelector(`.p[data-id="${id}"] a.nb-badge[href="#notebook?p=pg-z"]`, { timeout: 15000 });
  await ctx.close();
});

test("logged out: no badge and no notebook request", async (b, base) => {
  const ctx = await b.newContext(); const repo = new FakeRepo();
  await ctx.route("https://api.github.com/**", (r) => repo.handle(r));
  const page = await ctx.newPage(); await page.goto(base + "/index.html#today");
  await page.waitForSelector(".p[data-id]", { timeout: 30000 }); await page.waitForTimeout(1500);
  assert(!(await page.$("a.nb-badge")), "no badge");
  assert(!repo.requests.some((r) => r.includes("notebook")), "no notebook requests");
  await ctx.close();
});

/* ================= final review fixes ================= */
async function deckReadyPage(b, base, repo) {
  repo.setJson(D("dk-r", "meta.json"), { title: "Talk", pages: 2, status: "ready", source: "upload" });
  repo.put(D("dk-r", "p001.webp"), PNG); repo.put(D("dk-r", "p002.webp"), PNG);
  repo.setJson(P("pg-r"), { id: "pg-r", title: "R", updated: 1, blocks: [{ id: "bt", type: "text", md: "x", t: 1 }, { id: "bd", type: "deck", deck: "dk-r", note: "", notes: {}, hide: false, t: 1 }] });
  const o = await open(b, base, { hash: "#notebook?p=pg-r", repo });
  await o.page.click(".nb-stack");
  await o.page.waitForSelector(".slide-row");
  return o;
}
const typeNote = async (page, sel, text) => { await page.click(sel + " .nb-md").catch(() => {}); await page.fill(sel + " textarea", text); await page.dispatchEvent(sel + " textarea", "input"); };
const saved = (page) => until(async () => (await page.evaluate(() => NBS.status)) === "Saved" && (await page.evaluate(() => NBS.dirty.size)) === 0, 15000);

test("slides repo: new slides and photos go there, notes stay in the library", async (b, base) => {
  const repo = new FakeRepo(); repo.slides = true;
  const { ctx, page } = await deckPage(b, base, { repo });
  await page.setInputFiles(".nb-deck-file", PDF3);
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 3, null, { timeout: 30000 });
  const dk = await deckId(page);
  for (const f of ["p001.webp", "p003.webp", "meta.json", "source.pdf"]) assert(repo.has("S:" + D(dk, f)) && !repo.has(D(dk, f)), "in slides repo: " + f);
  assert(await saved(page), "saved");
  assert(repo.list("private/notebook/pages/").length === 1 && repo.list("S:private/notebook/pages/").length === 0, "page JSON in the library");
  await ctx.close();
});

test("slides repo: a link deck is queued there", async (b, base) => {
  const repo = new FakeRepo(); repo.slides = true;
  const { ctx, page } = await deckPage(b, base, { repo });
  await page.fill(".nb-deck-link", "https://indico.global/event/1/x.pdf"); await page.press(".nb-deck-link", "Enter");
  const dk = await deckId(page);
  await until(() => repo.has("S:private/notebook/queue/" + dk + ".json"), 10000);
  assert(repo.has("S:private/notebook/queue/" + dk + ".json") && !repo.has("private/notebook/queue/" + dk + ".json"), "queued in slides repo");
  await ctx.close();
});

test("slides repo: older slides kept in the library still show", async (b, base) => {
  const repo = new FakeRepo(); repo.slides = true;
  const { ctx, page } = await deckReadyPage(b, base, repo);
  await page.waitForFunction(() => document.querySelector('.slide-row[data-k="1"] img')?.src.startsWith("blob:"), null, { timeout: 10000 });
  await ctx.close();
});

test("slides repo: delete forever removes files in both repos", async (b, base) => {
  const repo = new FakeRepo(); repo.slides = true;
  repo.setJson(D("dk-o", "meta.json"), { pages: 1, status: "ready" }); repo.put(D("dk-o", "p001.webp"), PNG);
  repo.setJson("S:" + D("dk-n", "meta.json"), { pages: 1, status: "ready" }); repo.put("S:" + D("dk-n", "p001.webp"), PNG);
  repo.put("S:private/notebook/img/pg-x/a.webp", PNG);
  repo.setJson(P("pg-x"), { id: "pg-x", title: "X", updated: 1, blocks: [{ id: "a", type: "deck", deck: "dk-o", notes: {}, t: 1 }, { id: "c", type: "deck", deck: "dk-n", notes: {}, t: 1 }] });
  repo.setJson("private/notebook/index.json", { pages: [{ id: "pg-x", title: "X", updated: 1, trashed: 5 }] });
  const { ctx, page } = await open(b, base, { hash: "#notebook?trash=1", repo });
  page.on("dialog", (d) => d.accept());
  await page.click("[data-purge]");
  await until(() => !repo.has(P("pg-x")) && repo.list("S:private/notebook/").length === 0 && repo.list("private/notebook/decks/").length === 0, 10000);
  assert(repo.list("S:private/notebook/").length === 0, "slides repo emptied: " + repo.list("S:"));
  assert(repo.list("private/notebook/decks/").length === 0, "library decks emptied");
  await ctx.close();
});

test("admin shows storage used, and how to add the slides repo to the key", async (b, base) => {
  const repo = new FakeRepo();
  let o = await open(b, base, { hash: "#admin", repo });
  await o.page.waitForSelector("#adStore .meter");
  let t = await o.page.textContent("#adStore");
  assert(/20 MB of 1 GB/.test(t) && /arxiv_radar_slides/.test(t), "library only + hint: " + t);
  await o.ctx.close();
  repo.slides = true;
  o = await open(b, base, { hash: "#admin", repo });
  await o.page.waitForFunction(() => /Slides/.test(document.querySelector("#adStore")?.textContent || "") && /51 MB of 1 GB/.test(document.querySelector("#adStore").textContent));
  await o.ctx.close();
});

test("a ready deck starts folded as a stack and opens on tap", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(D("dk-r", "meta.json"), { title: "Talk", pages: 2, status: "ready", source: "upload" });
  repo.put(D("dk-r", "p001.webp"), PNG); repo.put(D("dk-r", "p002.webp"), PNG);
  repo.setJson(P("pg-r"), { id: "pg-r", title: "R", updated: 1, blocks: [{ id: "bd", type: "deck", deck: "dk-r", note: "", notes: { 2: { md: "plot", t: 1 } }, hide: false, t: 1 }] });
  const { ctx, page } = await open(b, base, { hash: "#notebook?p=pg-r", repo });
  await page.waitForSelector(".nb-stack");
  assert((await page.$$(".slide-row")).length === 0, "no slides while folded");
  const txt = await page.textContent(".nb-stack");
  assert(txt.includes("2 slides") && txt.includes("1 with notes"), "stack summary: " + txt);
  await page.waitForFunction(() => document.querySelector(".nb-stack img")?.src.startsWith("blob:"));
  await page.click(".nb-stack");
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 2);
  await page.click(".nb-fold");
  await page.waitForSelector(".nb-stack");
  await ctx.close();
});

test("remove a slide from a deck, then restore it", async (b, base) => {
  const repo = new FakeRepo(); const { ctx, page } = await deckReadyPage(b, base, repo);
  await page.click('.slide-row[data-k="1"] .nb-slide-rm');
  await page.waitForFunction(() => document.querySelectorAll(".slide-row:not([hidden])").length === 1);
  assert((await page.textContent(".nb-deck-head")).includes("1 removed"), "count shown");
  assert(await saved(page), "saved");
  assert(repo.json(P("pg-r")).blocks[1].gone["1"].on === true, "stored as removed");
  assert(repo.has(D("dk-r", "p001.webp")), "image kept for restore");
  await page.click(".nb-show-gone");
  await page.click('.slide-row[data-k="1"] .nb-slide-back');
  await page.waitForFunction(() => document.querySelectorAll(".slide-row:not([hidden])").length === 2 && !document.querySelector(".slide-row.gone"));
  assert(await saved(page), "saved again");
  assert(repo.json(P("pg-r")).blocks[1].gone["1"].on === false, "restored in repo");
  await ctx.close();
});

test("removing a slide with a note asks first", async (b, base) => {
  const repo = new FakeRepo(); const { ctx, page } = await deckReadyPage(b, base, repo);
  await typeNote(page, '.slide-row[data-k="2"]', "keep me");
  let asked = 0; page.on("dialog", (d) => { asked++; d.dismiss(); });
  await page.click('.slide-row[data-k="2"] .nb-slide-rm');
  await page.waitForTimeout(200);
  assert(asked === 1, "asked");
  assert((await page.$$eval(".slide-row:not([hidden])", (r) => r.length)) === 2, "not removed when cancelled");
  await ctx.close();
});

test("deck notes typed after a save conflict still reach the repo", async (b, base) => {
  const repo = new FakeRepo(); const { ctx, page } = await deckReadyPage(b, base, repo);
  repo.setJson(P("pg-r"), { ...repo.json(P("pg-r")), updated: 2, blocks: [{ id: "bt", type: "text", md: "other device", t: 2 }, repo.json(P("pg-r")).blocks[1]] });
  await typeNote(page, '.slide-row[data-k="1"]', "first");
  assert(await saved(page), "first save");
  await typeNote(page, '.slide-row[data-k="1"]', "first second");
  assert(await saved(page), "second save");
  const pg = repo.json(P("pg-r"));
  assert(pg.blocks[1].notes["1"].md === "first second", "note in repo: " + JSON.stringify(pg.blocks[1].notes));
  assert(pg.blocks[0].md === "other device", "other device's edit kept");
  await ctx.close();
});

test("a deleted block stays deleted after a save conflict", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-d"), { id: "pg-d", title: "D", updated: 1, blocks: [{ id: "b1", type: "text", md: "keep", t: 1 }, { id: "b2", type: "text", md: "drop me", t: 1 }] });
  const { ctx, page } = await open(b, base, { hash: "#notebook?p=pg-d", repo });
  await page.waitForSelector('.nb-block[data-bid="b2"]');
  repo.setJson(P("pg-d"), { id: "pg-d", title: "D", updated: 2, blocks: [{ id: "b1", type: "text", md: "keep, edited elsewhere", t: 2 }, { id: "b2", type: "text", md: "drop me", t: 1 }] });
  page.once("dialog", (d) => d.accept());
  await page.click('.nb-block[data-bid="b2"] [data-rm]');
  assert(await saved(page), "saved");
  const ids = repo.json(P("pg-d")).blocks.map((x) => x.id);
  assert(ids.join() === "b1", "blocks in repo: " + ids);
  assert((await page.$$(".nb-block")).length === 1, "one block on screen");
  await ctx.close();
});

test("overlapping saves never conflict with themselves", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-o"), { id: "pg-o", title: "O", updated: 1, blocks: [{ id: "b1", type: "text", md: "", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-o"); NBS.minGap = 0; });
  repo.delay = 400;
  await page.evaluate(async () => { for (const w of ["a", "ab", "abc"]) { _pg.blocks[0].md = w; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg, 0); await new Promise((r) => setTimeout(r, 150)); } });
  assert(await saved(page), "saved");
  assert(repo.json(P("pg-o")).blocks[0].md === "abc", "last text saved");
  assert(!repo.statuses.some((x) => x === "PUT 409" || x === "PUT 422"), "no self-conflicts: " + repo.statuses.join(","));
  await ctx.close();
});

test("save retries by itself when wifi is up but requests fail", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-w"), { id: "pg-w", title: "W", updated: 1, blocks: [{ id: "b1", type: "text", md: "", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-w"); NBS.retryMs = [300, 300, 300]; });
  repo.fail.set(P("pg-w"), { n: 2, status: 502, method: "PUT" });
  await page.evaluate(() => { _pg.blocks[0].md = "captive wifi"; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg, 0); });
  assert(await until(async () => (await page.evaluate(() => NBS.status)).startsWith("Offline")), "shows offline");
  assert(await saved(page), "saved without an online event or retyping");
  assert(repo.json(P("pg-w")).blocks[0].md === "captive wifi", "text in repo");
  await ctx.close();
});

test("rate-limited save waits and retries instead of failing", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-l"), { id: "pg-l", title: "L", updated: 1, blocks: [{ id: "b1", type: "text", md: "", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-l"); NBS.retryMs = [300, 300, 300]; });
  repo.fail.set(P("pg-l"), { n: 1, status: 403, method: "PUT", headers: { "x-ratelimit-remaining": "0", "retry-after": "0" } });
  await page.evaluate(() => { _pg.blocks[0].md = "many commits"; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg, 0); });
  assert(await saved(page), "saved after waiting");
  assert(repo.json(P("pg-l")).blocks[0].md === "many commits", "text in repo");
  await ctx.close();
});

test("typing does not rewrite the index on every save", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-i"), { id: "pg-i", title: "I", updated: 1, blocks: [{ id: "b1", type: "text", md: "", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-i"); NBS.minGap = 0; NBS.indexGap = 1500; });
  for (const w of ["one", "one two", "one two three"]) {
    await page.evaluate((w) => { _pg.blocks[0].md = w; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg, 0); }, w);
    assert(await saved(page), "saved " + w);
  }
  const idxPuts = () => repo.requests.filter((r) => r === "PUT /repos/SubhajitIITG/arxiv_radar_library/contents/private/notebook/index.json").length;
  assert(idxPuts() === 1, "index written once, got " + idxPuts());
  assert(await until(() => (repo.json("private/notebook/index.json").pages[0].text || "").includes("three"), 5000), "index catches up later");
  await page.evaluate(() => { _pg.title = "New title"; nbScheduleSave(_pg, 0); });
  assert(await until(() => repo.json("private/notebook/index.json").pages[0].title === "New title"), "title change written");
  await ctx.close();
});

test("commits to one page are spaced out while typing", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-g"), { id: "pg-g", title: "G", updated: 1, blocks: [{ id: "b1", type: "text", md: "", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-g"); NBS.minGap = 2000; });
  await page.evaluate(async () => { for (const w of ["a", "ab", "abc", "abcd"]) { _pg.blocks[0].md = w; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg, 0); await new Promise((r) => setTimeout(r, 250)); } });
  await page.waitForTimeout(300);
  const puts = () => repo.requests.filter((r) => r.startsWith("PUT") && r.endsWith("pages/pg-g.json")).length;
  assert(puts() === 1, "one commit so far, got " + puts());
  assert(await saved(page), "saved");
  assert(repo.json(P("pg-g")).blocks[0].md === "abcd" && puts() === 2, "last text in the second commit, got " + puts());
  await ctx.close();
});

test("leaving the page saves straight away", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson(P("pg-h"), { id: "pg-h", title: "H", updated: 1, blocks: [{ id: "b1", type: "text", md: "", t: 1 }] });
  const { ctx, page } = await open(b, base, { repo });
  await page.evaluate(async () => { window._pg = await nbLoadPage("pg-h"); });
  await page.evaluate(() => { _pg.blocks[0].md = "before switching tab"; _pg.blocks[0].t = Date.now(); nbScheduleSave(_pg, 60000);
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  assert(await until(() => repo.json(P("pg-h")).blocks[0].md === "before switching tab", 3000), "saved on hide");
  await ctx.close();
});

test("a rate-limited slide upload carries on", async (b, base) => {
  const { ctx, page, repo } = await deckPage(b, base);
  await page.evaluate(() => { NBS.retryMs = [300, 300, 300]; });
  const dk = await deckId(page);
  repo.fail.set(D(dk, "p002.webp"), { n: 1, status: 429, method: "PUT", headers: { "retry-after": "0" } });
  await page.setInputFiles(".nb-deck-file", PDF3);
  await page.waitForFunction(() => document.querySelectorAll(".slide-row").length === 3, null, { timeout: 30000 });
  assert(repo.has(D(dk, "p003.webp")), "all slides uploaded");
  await ctx.close();
});

/* ================= subpages and saved links ================= */
const IDXP = "private/notebook/index.json";
function confIndex(repo) {
  repo.setJson(IDXP, { pages: [
    { id: "pg-c", parent: "", title: "DAE 2026 conference", date: "2026-12-10", labels: [], papers: [], snippet: "" },
    { id: "pg-t1", parent: "pg-c", title: "Talk on charm mixing", date: "2026-12-11", labels: [], papers: [], snippet: "" },
    { id: "pg-t2", parent: "pg-c", title: "Talk on kaons", date: "2026-12-12", labels: [], papers: [], snippet: "" },
    { id: "pg-x", parent: "", title: "Idea", date: "2026-12-01", labels: [], papers: [], snippet: "" } ] });
  repo.setJson(P("pg-c"), { id: "pg-c", title: "DAE 2026 conference", date: "2026-12-10", labels: [], blocks: [], updated: 1 });
  repo.setJson(P("pg-t1"), { id: "pg-t1", parent: "pg-c", title: "Talk on charm mixing", date: "2026-12-11", labels: [], blocks: [], updated: 1 });
}

test("subpage: made under a page, listed there, with the path back", async (b, base) => {
  const { ctx, page, repo } = await open(b, base, { hash: "#notebook" });
  await page.waitForSelector("[data-nb=new]"); await newPage(page, "DAE 2026 conference");
  const parent = await page.evaluate(() => NBV.page.id);
  await page.click("[data-nb=add-sub]");
  await page.waitForFunction((p) => NBV.page && NBV.page.id !== p && NBV.page.parent === p, parent);
  await page.waitForSelector(`.nb-path a[href*="${parent}"]`); // the subpage is on screen
  await page.fill("#nbTitle", "Talk on charm mixing"); await page.dispatchEvent("#nbTitle", "input");
  const child = await page.evaluate(() => NBV.page.id);
  assert((await page.textContent(".nb-path")).includes("DAE 2026 conference"), "path shows the parent: " + (await page.textContent(".nb-path")));
  assert(await until(() => (repo.json(P(child)) || {}).parent === parent), "parent stored with the page");
  assert(await until(() => (repo.json(IDXP)?.pages || []).some((e) => e.id === child && e.parent === parent && e.title.includes("charm"))), "index knows the parent");
  await page.click(`.nb-path a[href*="${parent}"]`);
  await page.waitForSelector(`.nb-subs a[data-id="${child}"]`);
  assert((await page.textContent(".nb-subs")).includes("Talk on charm mixing"), "listed under the parent");
  await ctx.close();
});

test("notebook list: top-level pages with a subpage count; search finds subpages", async (b, base) => {
  const repo = new FakeRepo(); confIndex(repo);
  const { ctx, page } = await open(b, base, { hash: "#notebook", repo });
  await page.waitForSelector('.nb-item[data-id="pg-c"]');
  assert(!(await page.$('.nb-item[data-id="pg-t1"]')), "subpages not at the top level");
  assert((await page.textContent('.nb-item[data-id="pg-c"]')).includes("2 subpages"), "count shown");
  await page.fill("#nbSearch", "kaons"); await page.dispatchEvent("#nbSearch", "input");
  await page.waitForSelector('.nb-item[data-id="pg-t2"]');
  assert((await page.textContent('.nb-item[data-id="pg-t2"]')).includes("in DAE 2026 conference"), "shows where it lives");
  await ctx.close();
});

test("deleting a page moves it and its subpages to the trash", async (b, base) => {
  const repo = new FakeRepo(); confIndex(repo);
  const { ctx, page } = await open(b, base, { hash: "#notebook?p=pg-c", repo });
  await page.waitForSelector(".nb-subs");
  let msg = ""; page.once("dialog", (d) => { msg = d.message(); d.accept(); });
  await page.click("[data-nb=del-page]");
  const live = () => repo.json(IDXP).pages.filter((e) => !e.trashed).map((e) => e.id).join();
  assert(await until(() => live() === "pg-x"), "only the unrelated page left: " + live());
  assert(repo.json(IDXP).pages.filter((e) => e.trashed).length === 3, "three in the trash");
  assert(repo.has(P("pg-c")) && repo.has(P("pg-t1")), "page files kept as backup");
  assert(msg.includes("2 subpages") && /trash/i.test(msg), "asked first: " + msg);
  await page.waitForSelector('.nb-item[data-id="pg-x"]');
  assert(!(await page.$('.nb-item[data-id="pg-c"]')), "not in the list");
  await page.fill("#nbSearch", "kaons"); await page.dispatchEvent("#nbSearch", "input");
  await page.waitForFunction(() => document.querySelector("#v-notebook").textContent.includes("No pages match"));
  await ctx.close();
});

function trashIndex(repo) {
  confIndex(repo);
  const ix = repo.json(IDXP); ix.pages.forEach((e) => { if (e.id !== "pg-x") e.trashed = 5; }); repo.setJson(IDXP, ix);
}
test("trash: restore brings a page back with its subpages", async (b, base) => {
  const repo = new FakeRepo(); trashIndex(repo);
  const { ctx, page } = await open(b, base, { hash: "#notebook", repo });
  await page.waitForSelector(".nb-head [data-nb=trash]");
  const head = await page.$eval(".nb-head", (h) => [...h.querySelectorAll(".btn")].map((b) => b.textContent.trim()));
  assert(head.some((t) => t.startsWith("+ New page")) && head.some((t) => /^Trash/.test(t)), "Trash button beside New page: " + head);
  assert((await page.textContent(".nb-head [data-nb=trash]")).includes("3"), "shows how many pages are in the trash");
  await page.click(".nb-head [data-nb=trash]");
  await page.waitForSelector('.nb-trash .nb-item[data-id="pg-c"]');
  assert(!(await page.$('.nb-trash .nb-item[data-id="pg-t1"]')), "subpages travel with their page");
  await page.click('.nb-trash [data-restore="pg-c"]');
  assert(await until(() => repo.json(IDXP).pages.every((e) => !e.trashed)), "all restored");
  await page.goto(base + "/index.html#notebook");
  await page.waitForSelector('.nb-item[data-id="pg-c"]');
  await ctx.close();
});

test("trash: delete forever removes the page files", async (b, base) => {
  const repo = new FakeRepo(); trashIndex(repo);
  const { ctx, page } = await open(b, base, { hash: "#notebook?trash=1", repo });
  await page.waitForSelector('.nb-trash [data-purge="pg-c"]');
  page.once("dialog", (d) => d.accept());
  await page.click('.nb-trash [data-purge="pg-c"]');
  assert(await until(() => repo.json(IDXP).pages.map((e) => e.id).join() === "pg-x"), "gone from the index");
  assert(await until(() => !repo.has(P("pg-c")) && !repo.has(P("pg-t1"))), "files deleted");
  await page.waitForFunction(() => /Trash is empty/.test(document.querySelector("#v-notebook").textContent));
  await ctx.close();
});

test("saved link shows the site and opens in a new tab", async (b, base) => {
  const { ctx, page } = await open(b, base, { hash: "#notebook" });
  await page.waitForSelector("[data-nb=new]"); await newPage(page, "Links");
  await page.click("[data-nb=add-link]");
  await page.fill(".nb-link-in", "https://indico.cern.ch/event/1234/contributions/5678/");
  await page.press(".nb-link-in", "Enter");
  await page.waitForSelector(".nb-linkcard");
  const c = await page.$eval(".nb-linkcard", (a) => [a.target, a.querySelector(".nb-host")?.textContent, a.textContent]);
  assert(c[0] === "_blank" && c[1] === "indico.cern.ch" && /Open/.test(c[2]), "card: " + c);
  await ctx.close();
});

test("slides box: just save the link, without fetching the PDF", async (b, base) => {
  const { ctx, page, repo } = await deckPage(b, base);
  const bid = await page.$eval(".nb-deck", (e) => e.dataset.bid);
  await page.fill(".nb-deck-link", "https://indico.cern.ch/event/1/contributions/2/");
  await page.click(".nb-deck-save-link");
  await page.waitForSelector(".nb-linkcard");
  assert(!repo.list("private/notebook/queue/").length, "nothing queued");
  const id = await page.evaluate(() => NBV.page.id);
  assert(await until(() => (repo.json(P(id))?.blocks || []).some((x) => x.id === bid && x.type === "slide" && x.url.includes("indico"))), "saved as a link block");
  await ctx.close();
});

/* ================= Admin profile ================= */
test("admin profile: talks link to their page; projects are shown", async (b, base) => {
  const repo = new FakeRepo();
  repo.setJson("private/me.json", { name: "Test Person", position: "PhD", affiliation: "IITG", bio: "b", interest: "i", links: [], emails: [],
    talks: [{ kind: "Talk", title: "A DAE talk", event: "DAE HEP 2026, IIT Hyderabad", when: "16–20 Dec 2026", url: "https://indico.global/event/18666/contributions/170791/" },
            { kind: "Poster", title: "No link poster", event: "E", when: "2025" }],
    education: [], schools: [], projects: [{ title: "phi^4 renormalisation", with: "Dr S. Biswas, RKMVERI", when: "Jul 2022" }], group: [] });
  const { ctx, page } = await open(b, base, { hash: "#admin", repo });
  await page.waitForSelector(".me-list");
  const a = await page.$('.me-list a[href="https://indico.global/event/18666/contributions/170791/"]');
  assert(a && (await a.textContent()).includes("A DAE talk") && (await a.getAttribute("target")) === "_blank", "talk title links to Indico");
  assert(!(await page.$('.me-list a[href=""]')), "no empty links");
  assert((await page.textContent("#adMe")).includes("phi^4 renormalisation"), "projects shown");
  await page.click('[data-edit="talks"]');
  assert(await page.$('.me-edit [data-k="url"]'), "talk editor has a link field");
  await ctx.close();
});

test("admin login page lists every private section", async (b, base) => {
  const { ctx, page } = await open(b, base, { hash: "#admin", admin: false });
  await page.waitForSelector("#adKey");
  const t = await page.textContent("#v-admin");
  for (const w of ["For you", "Library", "Jobs", "Notebook", "People"]) assert(t.includes(w), "mentions " + w + ": " + t.slice(0, 200));
  await ctx.close();
});

/* ================= runner ================= */
(async () => {
  const filter = process.argv[2] || "";
  const server = await serve(), base = "http://localhost:" + server.address().port;
  const browser = await chromium.launch();
  let pass = 0, fail = 0;
  for (const t of TESTS.filter((t) => t.name.includes(filter))) { LAST.errors = [];
    try { await t.fn(browser, base); pass++; console.log("ok   " + t.name); }
    catch (e) { fail++; console.log("FAIL " + t.name + "\n     " + e.message.split("\n")[0] + (LAST.errors.length ? "\n     page errors: " + LAST.errors.join(" | ") : "")); }
  }
  await browser.close(); server.close();
  console.log(`# pass ${pass} fail ${fail}`);
  process.exit(fail ? 1 : 0);
})();
module.exports = { FakeRepo };
