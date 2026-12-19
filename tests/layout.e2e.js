// Layout tests: the laptop menu can be hidden for a full-width page.
// Run: node tests/layout.e2e.js [filter]
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/json" };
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
function assert(c, msg) { if (!c) throw new Error(msg); }
const TESTS = []; const test = (name, fn) => TESTS.push({ name, fn });
async function open(browser, base, width, hash = "#today", hidden = false) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  if (hidden) await ctx.addInitScript(() => localStorage.setItem("ar-rail", "hidden"));
  await ctx.route("https://api.github.com/**", (r) => r.fulfill({ status: 404, json: {} }));
  const page = await ctx.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(base + "/index.html" + hash);
  await page.waitForSelector("#v-today .p, #v-today .empty, .view:not([hidden]) > *", { timeout: 20000 });
  return { ctx, page, errors };
}
const viewWidth = (page) => page.evaluate(() => document.querySelector(".view:not([hidden])").getBoundingClientRect().width);
const railShown = (page) => page.evaluate(() => { const r = document.querySelector(".rail").getBoundingClientRect(); return r.width > 0 && r.right > 0 && getComputedStyle(document.querySelector(".rail")).visibility !== "hidden"; });

test("laptop: the menu button hides the menu and the page widens", async (b, base) => {
  const { ctx, page, errors } = await open(b, base, 1440);
  const btn = await page.$(".rail-toggle");
  assert(btn && (await btn.isVisible()), "menu button visible");
  assert((await btn.getAttribute("aria-expanded")) === "true", "says the menu is open");
  const w0 = await viewWidth(page);
  await btn.click(); await page.waitForTimeout(350);
  assert(!(await railShown(page)), "menu hidden");
  assert((await btn.getAttribute("aria-expanded")) === "false", "says the menu is closed");
  assert(await btn.isVisible(), "button still there to bring it back");
  const w1 = await viewWidth(page);
  assert(w1 > w0 + 120, `page wider: ${w0} -> ${w1}`);
  await page.reload(); await page.waitForTimeout(400);
  assert(!(await railShown(page)), "remembered after reload");
  await page.click(".rail-toggle"); await page.waitForTimeout(350);
  assert(await railShown(page), "menu back");
  assert(!errors.length, "page errors: " + errors.join(" | "));
  await ctx.close();
});

test("phone: no menu button; bottom tabs stay", async (b, base) => {
  const { ctx, page } = await open(b, base, 390);
  const btn = await page.$(".rail-toggle");
  assert(!btn || !(await btn.isVisible()), "no menu button on phones");
  assert(await railShown(page), "bottom tabs shown");
  await ctx.close();
});

test("hidden menu: content does not sit under the button", async (b, base) => {
  for (const w of [1000, 1440]) {
    const { ctx, page } = await open(b, base, w);
    await page.click(".rail-toggle"); await page.waitForTimeout(350);
    const [bt, v] = await page.evaluate(() => [document.querySelector(".rail-toggle").getBoundingClientRect().right, document.querySelector(".view:not([hidden])").getBoundingClientRect().left]);
    assert(v >= bt + 4, `at ${w}px the page starts at ${v}, button ends at ${bt}`);
    assert((await page.evaluate(() => document.documentElement.scrollWidth)) <= w, "no sideways scroll at " + w);
    await ctx.close();
  }
});

// cards in a row: the first two paper cards share a top edge
const sideBySide = (page) => page.evaluate(() => {
  const [a, b] = [...document.querySelectorAll(".view:not([hidden]) article.p")]; if (!a || !b) return null;
  const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.abs(ra.top - rb.top) < 2 && rb.left > ra.right; });
const cardWidth = (page) => page.evaluate(() => document.querySelector(".view:not([hidden]) article.p").getBoundingClientRect().width);

test("wide page: paper cards go two to a row, each still readable", async (b, base) => {
  for (const [w, hash, hidden, want] of [[1600, "#published", true, true], [1600, "#today", true, true], [1440, "#published", false, true],
                                         [1280, "#today", false, false], [1100, "#published", false, false]]) {
    const { ctx, page } = await open(b, base, w, hash, hidden);
    await page.waitForSelector(".view:not([hidden]) article.p ~ article.p", { timeout: 20000 });
    const got = await sideBySide(page), cw = await cardWidth(page);
    assert(got === want, `${hash} at ${w}px (menu ${hidden ? "hidden" : "shown"}): two to a row ${got}, wanted ${want}`);
    assert(cw >= 440, `${hash} at ${w}px: card only ${cw}px wide`);
    await ctx.close();
  }
});

test("very wide screen, menu hidden: Published uses three columns", async (b, base) => {
  const { ctx, page } = await open(b, base, 2200, "#published", true);
  await page.waitForSelector(".view:not([hidden]) article.p ~ article.p ~ article.p", { timeout: 20000 });
  const tops = await page.evaluate(() => [...document.querySelectorAll(".view:not([hidden]) article.p")].slice(0, 3).map((a) => Math.round(a.getBoundingClientRect().top)));
  assert(new Set(tops).size === 1, "first three in one row: " + tops);
  await ctx.close();
});

test("day headings and Show more stay full width in the grid", async (b, base) => {
  const { ctx, page } = await open(b, base, 1600, "#published", true);
  await page.waitForSelector(".view:not([hidden]) article.p ~ article.p", { timeout: 20000 });
  const [dg, view] = await page.evaluate(() => [document.querySelector(".view:not([hidden]) .daygroup ~ .daygroup, .view:not([hidden]) .daygroup").getBoundingClientRect().width, document.querySelector(".view:not([hidden])").getBoundingClientRect().width]);
  assert(dg > view * .9, `day heading ${dg} of ${view}`);
  await ctx.close();
});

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
