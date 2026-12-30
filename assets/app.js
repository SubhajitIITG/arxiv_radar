/* Flavor Radar – reading app. Static; data in data/*.json written daily by scripts/update.py. */
"use strict";

// research areas in priority order (main label of a paper = highest-priority area it clearly belongs to)
const AREAS = ["flavor", "eft", "collider", "neutrino", "cosmo", "ml"];
const AREA_NAME = { flavor: "Flavor", eft: "EFT", collider: "Collider", neutrino: "Neutrino", cosmo: "DM & Cosmo", ml: "AI/ML", dm: "DM & Cosmo", baryo: "DM & Cosmo", other: "Other" };
const prio = (p) => { const i = AREAS.indexOf(p.topics?.[0]); return i < 0 ? 99 : i; };
const ARCH = "https://subhajitiitg.github.io/arxiv_radar_archive/data/"; // long-term archive repository
const SDK_URL = "https://cdn.jsdelivr.net/npm/@anthropic-ai/sdk@1.8.0/+esm";
const MODEL = "claude-opus-5-5";
const PAGE = 30;

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const ac = (k) => `var(--a-${k || "other"})`;
const ICON = {
  save: '<svg viewBox="0 0 24 24"><path d="M7 4h10v16l-5-3.5L7 20V4Z"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4"/></svg>',
  ai: '<svg viewBox="0 0 24 24"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3Z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7L19 16Z"/></svg>',
  cite: '<svg viewBox="0 0 24 24"><path d="M7 7h4v4c0 3-1.5 5-4 6M14 7h4v4c0 3-1.5 5-4 6"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6V3Z"/><path d="M14 3v4h4M9 13h6M9 17h4"/></svg>',
  abs: '<svg viewBox="0 0 24 24"><path d="M5 7h14M5 12h14M5 17h9"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg>',
};

/* ---------------------------------------------------------------- state */
const S = { arch: null, mainMonths: new Set(), archMonths: new Set(), mainOther: new Set(), archOther: new Set(), mainYears: new Set(), archYears: new Set(), mainOtherYears: new Set(), archOtherYears: new Set(), idx: new Map(), index: null, stats: null, months: [], days: [], cache: {}, byId: new Map(), pubCache: {}, pubById: new Map(), pubMonths: [], citing: null, profile: null, shortOf: {} };
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
let LIB = lsGet("ar-lib", null);
if (!LIB) { // migrate the old reading list
  LIB = {};
  const old = lsGet("fr-saved", {});
  for (const [id, p] of Object.entries(old)) LIB[id] = { p, status: "toread", note: "", added: Date.now(), updated: Date.now() };
  lsSet("ar-lib", LIB);
}
const AI = lsGet("ar-ai", {});
let LIB_DEL = lsGet("ar-lib-del", {}); // deletions, so they sync too
const saveLib = () => { lsSet("ar-lib", LIB); lsSet("ar-lib-del", LIB_DEL); updateLibCount(); scheduleSync(); };
const saveAI = () => lsSet("ar-ai", AI);

/* ---- Admin: only the owner's GitHub key unlocks the private sections and personal data ----
   The key is checked with GitHub (/user must be the owner and the private repo must be readable).
   Personal data never sits in this public repo: it is read from the private repo with the key. */
const OWNER = "SubhajitIITG", PRIV_REPO = "SubhajitIITG/arxiv_radar_library";
let ADMIN = lsGet("ar-admin", null); // { token, login }
if (ADMIN) try { sessionStorage.removeItem("ar-key-rejected"); } catch {}
const ADMIN_TABS = new Set(["foryou", "library", "admin", "jobs", "conferences", "notebook"]);
const ghHeaders = (tok) => ({ Authorization: `Bearer ${tok}`, "X-GitHub-Api-Version": "2022-11-28" });
async function privGet(path, tok = ADMIN?.token) {
  const r = await fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/${path}`, { cache: "no-store", headers: { ...ghHeaders(tok), Accept: "application/vnd.github.raw+json" } });
  if (r.status === 401) { adminLogout("Your admin key is no longer valid. Log in again."); throw new Error("unauthorised"); }
  if (!r.ok) throw new Error(path + " " + r.status);
  return r.json();
}
const OV = {}; // year -> Map(id -> [match, why labels, watch])
function getOv(y) {
  if (!ADMIN) return Promise.resolve(null);
  if (!OV[y]) OV[y] = privGet(`overlay/${y}.json`).then((d) => new Map(Object.entries(d.p).map(([id, e]) => [id, [e[0], e[1].map((i) => d.themes[i]), e[2]]]))).catch(() => new Map());
  return OV[y];
}
async function applyOv(ps) { // put the private "For you" scores back on papers (admin only)
  if (!ADMIN || !ps.length) return ps;
  const years = [...new Set(ps.map((p) => (p.date || "0000").slice(0, 4)))];
  const maps = Object.fromEntries(await Promise.all(years.map(async (y) => [y, await getOv(y)])));
  for (const p of ps) { const e = maps[(p.date || "0000").slice(0, 4)]?.get(p.id); if (e) { p.match = e[0]; p.why = e[1]; p.watch = e[2]; } }
  return ps;
}
async function loadPrivate() { // profile, profile stats and "Cited you"
  const [prof, sp] = await Promise.all([privGet("profile.json"), privGet("stats_profile.json").catch(() => ({}))]);
  S.profile = { clusters: prof.clusters.map((c) => c.label), threshold: prof.match_threshold, watch: prof.watch_authors };
  for (const [m, v] of Object.entries(sp)) if (S.stats[m]) Object.assign(S.stats[m], v);
  privGet("citing.json").then((c) => { S.citing = c; if (["today", "foryou"].includes(parseHash().tab)) route(); }).catch(() => {});
}
function adminLogout(msg) { ADMIN = null; try { localStorage.removeItem("ar-admin"); if (msg) sessionStorage.setItem("ar-key-rejected", "1"); } catch {} if (msg) toast(msg); setTimeout(() => location.reload(), msg ? 1200 : 0); }
async function adminLogin(tok) {
  tok = tok.trim();
  const r = await fetch("https://api.github.com/user", { headers: ghHeaders(tok) });
  if (!r.ok) throw new Error("GitHub did not accept this key.");
  const u = await r.json();
  if ((u.login || "").toLowerCase() !== OWNER.toLowerCase()) throw new Error(`This key belongs to ${u.login}, not the owner.`);
  await privGet("profile.json", tok).catch(() => { throw new Error("The key works but cannot read the private repo (it needs Contents access to arxiv_radar_library)."); });
  ADMIN = { token: tok, login: u.login };
  lsSet("ar-admin", ADMIN);
}
document.documentElement.classList.toggle("is-admin", !!ADMIN);

async function getJSON(u) { const r = await fetch(u, { cache: "no-cache" }); if (!r.ok) throw new Error(u + " " + r.status); return r.json(); }
function getMonth(m) {
  const src = !S.mainMonths.has(m) && S.archMonths.has(m) ? `${ARCH}papers/${m}.json` : `data/papers/${m}.json`;
  if (!S.cache[m]) S.cache[m] = getJSON(src).then(applyOv).then((ps) => { ps.forEach((p) => S.byId.set(p.id, p)); return ps; }).catch(() => []);
  return S.cache[m];
}
function getOtherYear(y) {
  const k = "oidx:" + y;
  const srcs = [S.mainOtherYears.has(y) ? `data/index_other/${y}.json` : null, S.archOtherYears.has(y) ? `${ARCH}index_other/${y}.json` : null].filter(Boolean);
  if (!S.cache[k]) S.cache[k] = Promise.all(srcs.map((u) => getJSON(u).catch(() => []))).then((parts) => parts.flat().map((r) => {
    const p = { id: r[0], date: r[1], title: r[2], au: r[3], topics: r[4], tags: r[5], match: r[6], cites: r[7], primary: r[8], subtopics: r[9] || [], lite: true, other: true };
    if (!S.byId.has(p.id) && !S.idx.has(p.id)) S.idx.set(p.id, p);
    return p;
  })).then(applyOv);
  return S.cache[k];
}
function getYear(y) {
  const k = "idx:" + y;
  const src = !S.mainYears.has(y) && S.archYears.has(y) ? `${ARCH}index/${y}.json` : `data/index/${y}.json`;
  if (!S.cache[k]) S.cache[k] = getJSON(src).then((rows) => rows.map((r) => {
    const p = { id: r[0], date: r[1], title: r[2], au: r[3], allAu: r[10] || r[3], topics: r[4], tags: r[5], match: r[6], cites: r[7], primary: r[8], subtopics: r[9] || [], jref: r[11] || "", doi: r[12] || "", lite: true };
    if (!S.byId.has(p.id)) S.idx.set(p.id, p);
    return p;
  })).then(applyOv).catch(() => []);
  return S.cache[k];
}
function getOther(m) {
  const k = "other:" + m;
  const src = !S.mainOther.has(m) && S.archOther.has(m) ? `${ARCH}other/${m}.json` : `data/other/${m}.json`;
  if (!S.cache[k]) S.cache[k] = getJSON(src).then((ps) => { ps.forEach((p) => S.byId.has(p.id) || S.byId.set(p.id, p)); return ps; }).catch(() => []);
  return S.cache[k];
}
function getPub(m) {
  const src = !S.mainPub?.has(m) && S.archPub?.has(m) ? `${ARCH}published/${m}.json` : `data/published/${m}.json`;
  if (!S.pubCache[m]) S.pubCache[m] = getJSON(src).then(applyOv).then((ps) => {
    ps.forEach((p) => { p.key = "pub:" + (p.doi || p.id); S.pubById.set(p.key, p); }); return ps;
  }).catch(() => []);
  return S.pubCache[m];
}
const aid = (p) => p.arxiv || (p.id && !p.id.startsWith("doi:") && !p.id.startsWith("pub:") ? p.id : "");
const JNAME = { PRL: "Phys. Rev. Lett.", PRD: "Phys. Rev. D", JHEP: "JHEP", EPJC: "Eur. Phys. J. C", PLB: "Phys. Lett. B", NPB: "Nucl. Phys. B" };
const JABBR = [[/Phys\.?\s*Rev\.?\s*Lett/i, "PRL"], [/Phys\.?\s*Rev\.?\s*D\b/i, "PRD"], [/JHEP|High\s*Energy\s*Phys/i, "JHEP"], [/Eur\.?\s*Phys\.?\s*J\.?\s*C\b/i, "EPJC"],
  [/Phys\.?\s*Lett\.?\s*B\b/i, "PLB"], [/Nucl\.?\s*Phys\.?\s*B\b/i, "NPB"], [/JCAP|Cosmol(ogy)?\.?\s*Astropart/i, "JCAP"], [/Phys\.?\s*Rev\.?\s*C\b/i, "PRC"], [/Phys\.?\s*Rev\.?\s*X\b/i, "PRX"],
  [/Rev\.?\s*Mod\.?\s*Phys/i, "RMP"], [/Phys\.?\s*Rept|Phys(ics)?\.?\s*Reports/i, "Phys. Rep."], [/Nucl\.?\s*Phys\.?\s*A\b/i, "NPA"], [/PTEP|Prog\.?\s*Theor\.?\s*Exp/i, "PTEP"], [/Chin(ese)?\.?\s*Phys\.?\s*C\b/i, "CPC"],
  [/SciPost/i, "SciPost"], [/Eur\.?\s*Phys\.?\s*J\.?\s*Plus/i, "EPJ Plus"], [/Eur\.?\s*Phys\.?\s*J\.?\s*A\b/i, "EPJA"], [/Nature\s*Phys/i, "Nat. Phys."], [/Nature/i, "Nature"], [/Astrophys\.?\s*J|ApJ/i, "ApJ"],
  [/Mon\.?\s*Not|MNRAS/i, "MNRAS"], [/Class\.?\s*Quant/i, "CQG"], [/J\.?\s*Phys\.?\s*G/i, "J. Phys. G"], [/Int\.?\s*J\.?\s*Mod\.?\s*Phys\.?\s*A/i, "IJMPA"], [/Mod\.?\s*Phys\.?\s*Lett\.?\s*A/i, "MPLA"],
  [/Annals|Ann\.?\s*Rev/i, "Ann. Rev."], [/Universe/i, "Universe"], [/Symmetry/i, "Symmetry"], [/PoS\b/i, "PoS"]];
function jInfo(p) { // { label, ref, url } for any journal; null for preprints
  const ref = p.pub ? p.jref : p.journal || p.jref || "";
  if (!ref && !p.pub) return null;
  const ab = p.pub || (JABBR.find(([rx]) => rx.test(ref)) || [])[1] || ref.replace(/[\d(].*$/, "").replace(/[.,\s]+$/, "").slice(0, 18);
  const yr = (ref.match(/\((19|20)\d\d\)/) || ref.match(/\b(19|20)\d\d\b/) || [""])[0].replace(/[()]/g, "");
  const url = p.doi ? "https://doi.org/" + p.doi : aid(p) ? `https://inspirehep.net/literature?q=arxiv:${aid(p)}` : "";
  return { label: ab + (yr ? " " + yr : ""), ref, url };
}
const jTag = (p) => { const j = jInfo(p); if (!j) return "";
  return j.url ? `<a class="jtag" href="${esc(j.url)}" target="_blank" rel="noopener" title="${esc(j.ref)} · open the article">${esc(j.label)} ↗</a>` : `<span class="jtag" title="${esc(j.ref)}">${esc(j.label)}</span>`; };
const jShort = (ref) => (/Phys\.?\s*Rev\.?\s*Lett/.test(ref) ? "PRL" : /Phys\.?\s*Rev\.?\s*D\b/.test(ref) ? "PRD" : /JHEP|High\s*Energy\s*Phys/.test(ref) ? "JHEP" : /Eur\.?\s*Phys\.?\s*J\.?\s*C/.test(ref) ? "EPJC" : /Phys\.?\s*Lett\.?\s*B/.test(ref) ? "PLB" : /Nucl\.?\s*Phys\.?\s*B/.test(ref) ? "NPB" : "");
const HEP = new Set(["hep-ph", "hep-ex", "hep-lat"]);
const kindOf = (p) => (p.pub ? "published" : p.replaced ? "replaced" : p.remote || !p.primary || HEP.has(p.primary) ? "preprint" : "cross");
const KIND_LABEL = { preprint: "Preprint", cross: "Cross-list", published: "Published", replaced: "Replacement" };
const KIND_PLURAL = { preprint: "preprints", cross: "cross-lists", published: "published papers", replaced: "replacements" };
const REPL = {};
const getReplaced = async (m) => (REPL[m] = REPL[m] || ((S.index.replaced || []).includes(m) ? getJSON(`data/replaced/${m}.json`).then((l) => l.map((x) => ({ ...x, replaced: true }))).catch(() => []) : Promise.resolve([])));
const monthsBetween = (a, b) => { if (a > b) [a, b] = [b, a]; return S.months.filter((m) => m >= a && m <= b); };
const getRange = async (a, b) => (await Promise.all(monthsBetween(a, b).map(getMonth))).flat();
const paper = (id) => (id?.startsWith("pub:") ? S.pubById.get(id) : S.byId.get(id)) || LIB[id]?.p || S.idx.get(id);
const isMatch = (p) => (p.match || 0) >= (S.profile?.threshold ?? 1e9);
const fmtMonth = (m) => new Date(m + "-15").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const fmtMon = (m) => new Date(m + "-15").toLocaleDateString("en-GB", { month: "short" });
// arXiv lists a paper the evening after the 14:00 ET cutoff following its submission:
// Mon–Thu submissions appear in the next day's listing, Fri–Sun submissions in Monday's or Tuesday's.
// arXiv holidays have no submission deadline (same list as scripts/update.py, from info.arxiv.org/help/availability.html)
const ARXIV_HOLIDAYS = new Set(["2025-12-25", "2026-01-01", "2026-01-19", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-10-11", "2027-11-11", "2027-12-24", "2027-12-31"]);
const isThanksThu = (d) => { const x = new Date(d + "T12:00Z"); if (x.getUTCMonth() !== 10 || x.getUTCDay() !== 4) return false;
  const first = 1 + ((4 - new Date(Date.UTC(x.getUTCFullYear(), 10, 1)).getUTCDay() + 7) % 7); return x.getUTCDate() === first + 21; };
const wkday = (d) => new Date(d + "T12:00Z").getUTCDay();
const noDeadline = (d) => wkday(d) === 0 || wkday(d) === 6 || ARXIV_HOLIDAYS.has(d) || isThanksThu(d);
function approxListing(d) { // submission day -> arXiv listing day (assumes before the 14:00 ET deadline)
  while (noDeadline(d)) d = addDays(d, 1);
  do d = addDays(d, 1); while (wkday(d) === 0 || wkday(d) === 6);
  return d;
}
const listedOf = (p) => p.listed || approxListing(p.date);
const prevMonth = (m) => { const [y, mo] = m.split("-").map(Number); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
function listDays() { // listing days with papers, as on arxiv.org/list/<cat>/new
  const set = new Set();
  for (const m of S.months) {
    const st = S.stats[m]; if (!st) continue;
    if (st.listed) Object.keys(st.listed).forEach((d) => set.add(d));
    else Object.keys(st.days || {}).forEach((d) => set.add(approxListing(d)));
  }
  return [...set].sort();
}
function listingOf(d) {
  const wd = new Date(d + "T12:00").getDay(); // 0 Sun .. 6 Sat
  if (wd >= 1 && wd <= 4) return { d: addDays(d, 1), approx: false };
  if (wd === 5) return { d: addDays(d, 3), approx: true, alt: addDays(d, 4) };
  return { d: addDays(d, wd === 6 ? 3 : 2), approx: false };
}
function ago(iso) {
  const t = Date.parse(iso.replace(" UTC", "Z").replace(" ", "T"));
  if (!t) return iso;
  const h = (Date.now() - t) / 36e5;
  return h < 1 ? `${Math.max(1, Math.round(h * 60))} min ago` : h < 48 ? `${Math.round(h)} h ago` : `${Math.round(h / 24)} days ago`;
}
const fmtD = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const fmtDay = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
const addDays = (d, n) => new Date(new Date(d + "T12:00").getTime() + n * 864e5).toISOString().slice(0, 10);

function typeset(el) {
  if (!window.renderMathInElement || !el) return;
  try {
    renderMathInElement(el, { delimiters: [{ left: "$$", right: "$$", display: false }, { left: "$", right: "$", display: false }, { left: "\\(", right: "\\)", display: false }],
      throwOnError: false, ignoredTags: ["script", "noscript", "style", "textarea", "pre", "code", "option", "select"], ignoredClasses: ["nomath"] });
  } catch { /* ignore */ }
}
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 1900); }
async function copy(text, msg = "Copied") { try { await navigator.clipboard.writeText(text); toast(msg); } catch { sheet("Copy", text); } }
function sheet(title, body) { $("#sheetTitle").textContent = title; $("#sheetBody").textContent = body; $("#sheet").hidden = false; }
$("#sheetClose").onclick = () => ($("#sheet").hidden = true);
$("#sheet").onclick = (e) => { if (e.target.id === "sheet") $("#sheet").hidden = true; };
$("#sheetCopy").onclick = () => copy($("#sheetBody").textContent);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#sheet").hidden = true; });
function download(name, text, type = "text/plain") {
  if (window.AndroidBridge) { try { window.AndroidBridge.share(name, text); return; } catch { /* fall back */ } }
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
function updateLibCount() { const n = Object.keys(LIB).filter((k) => LIB[k].status !== "done").length; $("#libCount").textContent = n || ""; }

/* ---------------------------------------------------------------- paper rendering */
const THEME_SHORT = (t) => ({
  "SMEFT / LEFT & Wilson coefficients": "SMEFT/LEFT", "Rare decays, meson mixing & LFV": "rare decays", "Top-quark SMEFT & top FCNC": "top EFT",
  "EDMs & CP-violating operators": "EDM/CPV", "Dark-matter EFT (DSMEFT)": "DM-EFT", "Invisible & light dark states in meson decays": "invisibles",
  "Anomalous dimensions, matching & multiloop EFT": "RGE/matching", "|V_cb|, |V_ub| & semileptonic b decays": "Vcb/Vub",
  "B_c & Λ_b decays, form factors, LCSR": "Bc/Λb & FFs", "Global fits & precision constraints": "global fits",
  "Future colliders (FCC-ee, muon collider, ILC, MUonE)": "future colliders", "Thermal EFT & electroweak baryogenesis": "thermal EFT/EWBG",
  "Neutrino EFT, νSMEFT & right-handed neutrinos": "ν-EFT", "Cosmology of EFT couplings (N_eff, BBN)": "Neff/BBN", "ALPs & light mediators in flavor": "ALPs in flavor",
}[t] || t);
function authorsHTML(p) {
  const w = new Set(p.watch || []), a = p.authors;
  const f = (x) => (w.has(x) ? `<b>${esc(x)}</b>` : esc(x));
  if (a.length <= 4) return a.map(f).join(", ");
  const extra = a.slice(4).filter((x) => w.has(x));
  return [...a.slice(0, 3), ...extra].map(f).join(", ") + `, <span class="more" data-act="authors">+${a.length - 3 - extra.length} more</span>`;
}
function hl(text, phrases) {
  let h = esc(text);
  for (const ph of phrases || []) {
    if (!ph || ph.length < 3 || /[$\\]/.test(ph)) continue;
    const rx = new RegExp(esc(ph).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    h = h.replace(rx, (m) => `<mark>${m}</mark>`);
  }
  return h;
}
function aiHTML(id) {
  const a = AI[id];
  if (!a) return "";
  return `<div class="ai-box" data-ai>
    <p class="theme">${hl(a.theme, a.highlights)}</p>
    ${a.key_points?.length ? `<ul>${a.key_points.map((k) => `<li>${hl(k, a.highlights)}</li>`).join("")}</ul>` : ""}
    ${a.methods?.length ? `<div class="row"><b>Methods</b>${esc(a.methods.join(" · "))}</div>` : ""}
    ${a.relevance ? `<div class="row"><b>For you</b>${esc(a.relevance)}</div>` : ""}
    <div class="foot"><span>${esc(a.by || "Claude")} · ${a.deep ? "read the full paper" : "from the abstract"}</span>
      ${a.deep || id.startsWith("pub:doi") ? "" : `<button data-act="deep">Read full paper</button>`}<button data-act="ai-hide">Hide</button></div></div>`;
}
function noteViewHTML(id) {
  const n = LIB[id]?.note;
  return n ? `<div class="note-view" data-act="note">${esc(n)}</div>` : "";
}
function tagsHTML(p) {
  const main = p.topics[0];
  const jb = p.pub || jShort(p.journal || "");
  const kd = kindOf(p);
  const parts = [`<span class="kind kind-${kd}" title="${kd === "cross" ? "Cross-listed from " + esc(p.primary) + " into hep-ph/ex/lat" : kd === "preprint" ? "New arXiv submission in " + esc(p.primary || "hep") : kd === "replaced" ? `New version (v${p.version || 2}) of a paper first submitted ${esc(p.date)}` : KIND_LABEL[kd]}">${KIND_LABEL[kd]}${kd === "replaced" ? ` · v${p.version || 2}` : ""}${kd !== "published" && p.primary ? ` · ${esc(p.primary)}` : ""}</span>`];
  if (jb || p.journal || p.jref) parts.push(jTag(p));
  parts.push(`<span class="area" style="--c:${ac(main)}"><span class="dot" style="--c:${ac(main)}"></span>${esc(AREA_NAME[main] || main)}</span>`);
  if (p.pub && p.jref) parts[0] += ` <span class="jref nomath">${esc(p.jref.replace(/^\S+\s*/, ""))}</span>`;
  (p.tags || []).slice(0, 3).forEach((t) => parts.push(`<span class="t" data-tag="${esc(t)}">${esc(t)}</span>`));
  if (isMatch(p)) parts.push(`<span class="match" title="Match to your research profile: ${esc((p.why || []).join(", "))}">for you ${p.match}</span>`);
  return parts.join('<span class="sep">·</span>');
}
function paperHTML(p, { lead = false, open = false } = {}) {
  const key = p.key || p.id, a = aid(p);
  const href = a ? `https://arxiv.org/abs/${a}` : `https://doi.org/${p.doi}`;
  const saved = !!LIB[key];
  const cites = p.cites ?? null;
  const whyParts = [...(isMatch(p) ? (p.why || []).slice(0, 3).map(THEME_SHORT) : []), ...(p.watch || [])];
  const why = whyParts.length ? `<div class="why">${esc(whyParts.join(" · "))}</div>` : "";
  return `<article class="p ${lead ? "lead" : ""}" data-id="${key}">
    <div class="p-tags">${tagsHTML(p)}</div>
    <h3><a href="${href}" target="_blank" rel="noopener">${esc(p.title)}</a></h3>
    <div class="au">${authorsHTML(p)}</div>
    ${why}
    <div class="abs ${open ? "" : "clamp"}">${esc(p.abstract || p.summary?.aim || "No abstract available yet.")}${p.comment ? `<div class="muted small abs-c">${esc(p.comment)}</div>` : ""}</div>
    ${noteViewHTML(key)}
    ${aiHTML(key)}
    <div class="acts">
      <button class="act ${saved ? "on" : ""}" data-act="save" title="${saved ? "In your library" : "Save to library"}">${ICON.save}${saved ? "Saved" : "Save"}</button>
      <button class="act" data-act="note">${ICON.note}Note</button>
      <button class="act ai" data-act="ai" title="Summarise with your API key (Settings)">${ICON.ai}Summarise</button>
      <a class="act" href="${CLAUDE_URL(paperPrompt(p))}" target="_blank" rel="noopener" title="Open in claude.ai with this paper filled in – works with any Claude account">${ICON.ai.replace("<svg", '<svg style="opacity:.6"')}Ask Claude</a>
      <button class="act" data-act="cite">${ICON.cite}Cite</button>
      ${ADMIN && a && window.NB_PAPERS && NB_PAPERS[a] ? `<a class="act nb-badge" href="#notebook?p=${encodeURIComponent(NB_PAPERS[a])}" title="You mention this paper in your notebook">${ICON.note}In your notebook</a>` : ""}
      ${a ? `<a class="act" href="https://arxiv.org/pdf/${a}" target="_blank" rel="noopener">${ICON.pdf}PDF</a>` : ""}
      ${p.doi ? `<a class="act" href="https://doi.org/${esc(p.doi)}" target="_blank" rel="noopener" title="Journal version">${ICON.abs.replace("M5 7h14M5 12h14M5 17h9", "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6")}Journal</a>` : ""}
      <button class="act" data-act="abs">${ICON.abs}<span>${open ? "Less" : "Full abstract"}</span></button>
      <span class="grow"></span>
      ${cites && p.inspire ? `<a class="cites" href="https://inspirehep.net/literature/${p.inspire}" target="_blank" rel="noopener" title="INSPIRE citations">${cites} cite${cites === 1 ? "" : "s"}</a>` : ""}
      <span class="meta nomath">${a || ""}</span>
    </div>
  </article>`;
}
function briefHTML(p) {
  const jb = jInfo(p) ? jTag(p) + " · " : "";
  return `<div class="brief" data-id="${p.key || p.id}" data-act="expand" role="button" tabindex="0">
    <h4>${esc(p.title)}</h4><span class="chev">${ICON.chev}</span>
    <div class="bt">${jb}${p.lite ? `${esc(p.date)} · ${esc(p.au)}${p.cites ? ` · ${p.cites} cites` : ""} · ` : ""}${esc((p.tags || []).slice(0, 2).join(", ") || p.primary)}${isMatch(p) ? ` · <span style="color:var(--accent)">for you</span>` : ""}</div></div>`;
}
function rerender(id) {
  $$(`.p[data-id="${id}"]`).forEach((el) => {
    const p = paper(id); if (!p) return;
    const lead = el.classList.contains("lead"), open = !$(".abs", el).classList.contains("clamp");
    const tmp = document.createElement("div"); tmp.innerHTML = paperHTML(p, { lead, open });
    const nu = tmp.firstElementChild; el.replaceWith(nu); typeset(nu);
  });
}

/* ---------------------------------------------------------------- actions */
document.addEventListener("click", async (e) => {
  const tag = e.target.closest("[data-tag]");
  if (tag) return go("topic", { tag: tag.dataset.tag, r: "all" });
  const goto = e.target.closest("[data-goto]");
  if (goto) { e.preventDefault(); const [t, q] = goto.dataset.goto.split("?"); return go(t, Object.fromEntries(new URLSearchParams(q || ""))); }
  const absC = e.target.closest(".p .abs.clamp");
  if (absC && !e.target.closest("a")) { absC.classList.remove("clamp"); const l = $("[data-act=abs] span", absC.closest(".p")); if (l) l.textContent = "Less"; return; }
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const card = b.closest("[data-id]"), id = card?.dataset.id, p = id && paper(id);
  if (id && !p && b.dataset.act !== "expand") return;
  switch (b.dataset.act) {
    case "expand": {
      let full = p;
      if (!full || full.lite) { const lite = full || S.idx.get(id); if (lite) { await (lite.other ? getOther : getMonth)(lite.date.slice(0, 7)); full = S.byId.get(id) || lite; } }
      if (!full || full.lite) { window.open(`https://arxiv.org/abs/${id}`, "_blank", "noopener"); return; }
      const tmp = document.createElement("div"); tmp.innerHTML = paperHTML(full);
      const nu = tmp.firstElementChild; card.replaceWith(nu); typeset(nu); return;
    }
    case "authors": b.parentElement.innerHTML = p.authors.map(esc).join(", "); return;
    case "abs": { const a = $(".abs", card); const c = a.classList.toggle("clamp"); const l = $("[data-act=abs] span", card); if (l) l.textContent = c ? "Full abstract" : "Less"; return; }
    case "save":
      if (LIB[id]) { delete LIB[id]; LIB_DEL[id] = Date.now(); toast("Removed from library"); }
      else { LIB[id] = { p, status: "toread", note: "", added: Date.now(), updated: Date.now() }; toast("Saved to library"); }
      saveLib(); if (location.hash.startsWith("#library")) route(); else rerender(id); return;
    case "note": return openNote(card, p);
    case "cite": return openBib(p);
    case "ai": return summarise(card, p, false);
    case "deep": return summarise(card, p, true);
    case "ai-hide": $("[data-ai]", card)?.remove(); return;
    case "status": LIB[id].status = b.dataset.v; LIB[id].updated = Date.now(); saveLib(); route(); return;
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches(".brief")) e.target.click(); });

function openNote(card, p) {
  if ($(".note", card)) return $(".note textarea", card).focus();
  $(".note-view", card)?.remove();
  const wrap = document.createElement("div"); wrap.className = "note";
  wrap.innerHTML = `<textarea class="input" id="note-${p.id}" placeholder="Your thoughts, what to check, how it relates to your work…">${esc(LIB[p.id]?.note || "")}</textarea>
    <div class="nrow"><span data-st>${LIB[p.id] ? "Saved in your library" : "Writing a note also saves the paper"}</span><button class="btn" data-done>Done</button></div>`;
  $(".acts", card).before(wrap);
  const ta = $("textarea", wrap); ta.focus();
  let t;
  ta.oninput = () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (!LIB[p.id]) LIB[p.id] = { p, status: "toread", note: "", added: Date.now(), updated: Date.now() };
      LIB[p.id].note = ta.value; LIB[p.id].updated = Date.now(); saveLib();
      $("[data-st]", wrap).textContent = "Saved";
    }, 400);
  };
  $("[data-done]", wrap).onclick = () => { ta.oninput(); setTimeout(() => rerender(p.id), 450); };
}

/* ---------------------------------------------------------------- BibTeX */
function localBib(p) {
  const key = p.texkey || `arXiv:${p.id}`;
  const A = p.authors || (p.au ? p.au.replace(/ et al\.$/, "").split(", ") : []);
  const au = A.length > 15 ? A.slice(0, 15).join(" and ") + " and others" : A.join(" and ") + (p.lite && / et al\.$/.test(p.au || "") ? " and others" : "");
  const a = aid(p);
  const L = [`@article{${a || p.texkey ? key : "doi:" + p.doi},`, `    author = "${au}",`, `    title = "{${p.title.replace(/"/g, "''")}}",`];
  if (p.pub) L.push(`    journal = "${JNAME[p.pub]}",`);
  if (a) L.push(`    eprint = "${a}",`, `    archivePrefix = "arXiv",`, `    primaryClass = "${p.primary || (p.cats || [])[0] || "hep-ph"}",`);
  if (p.doi) L.push(`    doi = "${p.doi}",`);
  if (p.journal || p.jref) L.push(`    note = "${p.journal || p.jref}",`);
  L.push(`    year = "${p.date.slice(0, 4)}"`, "}");
  return L.join("\n");
}
async function openBib(p) {
  const a = aid(p);
  sheet(`Cite ${a ? "arXiv:" + a : p.doi}`, "Fetching from INSPIRE…");
  try {
    const r = await fetch(`https://inspirehep.net/api/literature?q=${encodeURIComponent(a ? "arxiv:" + a : `doi:"${p.doi}"`)}&format=bibtex`);
    const t = (await r.text()).trim();
    if (r.ok && t.startsWith("@")) { $("#sheetBody").textContent = t; return; }
  } catch { /* fall back */ }
  $("#sheetBody").textContent = localBib(p) + "\n\n% Not on INSPIRE yet – built from arXiv/journal data";
}

/* ---------------------------------------------------------------- Claude */
let SDK = null;
async function claude() {
  const key = lsGet("ar-key", "");
  if (!key) { const e = new Error("Add your API key in Settings to use the AI assistant."); e.nokey = true; throw e; }
  if (!SDK) SDK = (await import(SDK_URL)).default;
  return new SDK({ apiKey: key, dangerouslyAllowBrowser: true });
}
function aiError(err) {
  if (err.nokey || err.gemini) return err.message;
  if (SDK && err instanceof SDK.AuthenticationError) return "Your API key was rejected. Check it in Settings.";
  if (SDK && err instanceof SDK.PermissionDeniedError) return "This API key isn't allowed to use this model.";
  if (SDK && err instanceof SDK.RateLimitError) return "Rate limited by the API. Try again in a minute.";
  if (SDK && err instanceof SDK.BadRequestError) return "The API rejected the request: " + err.message;
  if (SDK && err instanceof SDK.APIError) return `API error ${err.status ?? ""}: ${err.message}`;
  return err.message || String(err);
}
/* ---- provider choice: Claude (own Anthropic key) or Gemini (free Google AI Studio key) ---- */
const provider = () => ({ gemini: "gemini", local: "local" }[lsGet("ar-provider", "claude")] || "claude");
const aiReady = () => (provider() === "local" ? !!lsGet("ar-lmodel", "") : !!lsGet(provider() === "gemini" ? "ar-gkey" : "ar-key", ""));
const aiName = () => ({ gemini: "Gemini", local: "Local model" }[provider()] || "Claude");
const localBase = () => (lsGet("ar-lbase", "http://localhost:11434/v1") || "").replace(/\/+$/, "");
async function localModels() {
  let r;
  try { r = await fetch(localBase() + "/models"); }
  catch { throw Object.assign(new Error(`Cannot reach ${localBase()}. Is Ollama / LM Studio running, and does it allow this website (see Settings)?`), { gemini: true }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Local server error ${r.status}`), { gemini: true });
  return (d.data || []).map((m) => m.id).filter(Boolean);
}
async function localChatCompletion(messages, json = false) {
  const model = lsGet("ar-lmodel", "");
  if (!model) { const e = new Error("Choose a local model in Settings."); e.nokey = true; throw e; }
  let r;
  try {
    r = await fetch(localBase() + "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, temperature: 0.2, stream: false, ...(json ? { response_format: { type: "json_object" } } : {}) }) });
  } catch { throw Object.assign(new Error(`Cannot reach ${localBase()}. Is the local model server running?`), { gemini: true }); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Local model error ${r.status}: ${d.error?.message || d.error || ""}`), { gemini: true });
  return d.choices?.[0]?.message?.content || "";
}
async function localAsk({ system, user, schema }) {
  const keys = Object.entries(schema.properties).map(([k, v]) => `"${k}" (${v.type}${v.description ? ": " + v.description : ""})`).join("; ");
  const text = await localChatCompletion([{ role: "system", content: system },
    { role: "user", content: `${user}\n\nAnswer with ONLY a JSON object with these keys: ${keys}.` }], true);
  return parseJSONLoose(text);
}
const GEMINI = "https://generativelanguage.googleapis.com/v1beta/";
function gErr(status, msg) {
  const e = new Error(status === 400 && /API key/i.test(msg || "") ? "Your Gemini key was rejected. Check it in Settings."
    : status === 403 ? "This Gemini key isn't allowed to use the model (" + (msg || "403") + ")."
    : status === 429 ? "Gemini free-tier limit reached. Wait a minute and try again."
    : `Gemini error ${status}: ${msg || "unknown"}`);
  e.gemini = true; return e;
}
async function geminiModels(key) {
  const r = await fetch(GEMINI + "models?pageSize=200", { headers: { "x-goog-api-key": key } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw gErr(r.status, d.error?.message);
  return (d.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, ""));
}
async function geminiModel() {
  let m = lsGet("ar-gmodel", "");
  if (m) return m;
  const key = lsGet("ar-gkey", "");
  const ms = await geminiModels(key);
  const ver = (n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const fam = lsGet("ar-gpref", "flash") === "pro" ? "pro" : "flash";
  const pick = (f) => ms.filter((n) => new RegExp(`^gemini-[\\d.]+-${f}(-\\d{3})?$`).test(n)).sort((a, b) => ver(b) - ver(a) || a.length - b.length)[0];
  m = pick(fam) || pick("flash") || ms.find((n) => /flash/.test(n) && !/lite|image|tts|live|audio/.test(n)) || "gemini-2.5-flash";
  lsSet("ar-gmodel", m);
  return m;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function gemini(body) {
  const key = lsGet("ar-gkey", "");
  if (!key) { const e = new Error("Add your Gemini key in Settings to use the AI assistant."); e.nokey = true; throw e; }
  const primary = await geminiModel();
  // free tier is often busy (503) or briefly rate-limited (429): retry, then try other free flash models
  const fallbacks = [primary, "gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite"].filter((m, i, a) => a.indexOf(m) === i);
  let r, d, last;
  outer: for (const model of fallbacks) {
    for (const wait of [0, 2500, 6000]) {
      if (wait) await sleep(wait);
      r = await fetch(`${GEMINI}models/${model}:generateContent`, { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": key }, body: JSON.stringify(body) });
      d = await r.json().catch(() => ({}));
      if (r.ok) break outer;
      last = r.status;
      if (r.status === 404) break;               // model not available: next model
      if (r.status !== 503 && r.status !== 429 && r.status !== 500) break outer; // real error
    }
  }
  if (!r.ok) {
    if (last === 404) lsSet("ar-gmodel", "");
    throw last === 503 || last === 500 ? Object.assign(new Error("Gemini is overloaded right now (free tier). Try again in a minute, or switch to a local model in Settings."), { gemini: true }) : gErr(r.status, d.error?.message);
  }
  const c = d.candidates?.[0];
  if (!c) throw new Error(d.promptFeedback?.blockReason ? "Gemini blocked this request." : "No answer from Gemini.");
  return c;
}
// Gemini's response schema is an OpenAPI subset: no additionalProperties, upper-case types
function gSchema(x) {
  if (Array.isArray(x)) return x.map(gSchema);
  if (x && typeof x === "object") { const o = {}; for (const [k, v] of Object.entries(x)) { if (k === "additionalProperties" || k === "strict") continue; o[k] = k === "type" ? String(v).toUpperCase() : gSchema(v); } return o; }
  return x;
}
function parseJSONLoose(t) {
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a >= 0 && b > a) return JSON.parse(t.slice(a, b + 1));
  throw new Error("Could not read the AI answer. Try again.");
}
async function geminiAsk({ system, user, schema, fetchUrls }) {
  const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }] };
  if (fetchUrls) { // URL context tool cannot be combined with a response schema
    body.tools = [{ url_context: {} }];
    body.contents[0].parts[0].text += `\n\nAnswer with only a JSON object with these keys: ${Object.keys(schema.properties).join(", ")} (${JSON.stringify(gSchema(schema).properties)}).`;
  } else body.generationConfig = { responseMimeType: "application/json", responseSchema: gSchema(schema) };
  const c = await gemini(body);
  return parseJSONLoose((c.content?.parts || []).map((p) => p.text || "").join(""));
}
async function ask(opts) {
  const pv = provider();
  return pv === "gemini" ? geminiAsk(opts) : pv === "local" ? localAsk({ ...opts, fetchUrls: false }) : claudeAsk(opts);
}
async function claudeAsk({ system, user, schema, effort = "low", fetchUrls = false }) {
  const c = await claude();
  const messages = [{ role: "user", content: user }];
  for (let turn = 0; turn < 4; turn++) {
    const msg = await c.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, format: { type: "json_schema", schema } },
      system,
      ...(fetchUrls ? { tools: [{ type: "web_fetch_20260209", name: "web_fetch", max_uses: 3, allowed_domains: ["arxiv.org"] }] } : {}),
      messages,
    });
    if (msg.stop_reason === "refusal") throw new Error("Claude declined this request.");
    if (msg.stop_reason === "pause_turn") { messages.push({ role: "assistant", content: msg.content }); continue; }
    if (msg.stop_reason === "max_tokens") throw new Error("The answer was cut off. Try again.");
    const text = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    return JSON.parse(text);
  }
  throw new Error("Claude took too many steps. Try again.");
}
const SUMMARY_SCHEMA = {
  type: "object", additionalProperties: false,
  required: ["theme", "highlights", "key_points", "methods", "relevance"],
  properties: {
    theme: { type: "string", description: "One or two sentences stating the paper's main theme and central claim." },
    highlights: { type: "array", items: { type: "string" }, description: "2-4 short exact phrases from theme or key_points to highlight." },
    key_points: { type: "array", items: { type: "string" }, description: "3-4 concrete findings, numbers or predictions." },
    methods: { type: "array", items: { type: "string" }, description: "Short labels for frameworks/methods/data used, e.g. SMEFT, one-loop matching, global fit, LCSR." },
    relevance: { type: "string", description: "One sentence on how this connects to the reader's research themes, or empty if it does not." },
  },
};
function systemPrompt() {
  return `You are a research assistant for a high-energy physics PhD student working on ${S.profile?.clusters?.join("; ") || "BSM physics with effective field theories"}. ` +
    "Write for an expert: precise, compact, no hype, no filler. Keep LaTeX in $...$ where notation helps. " +
    "Never invent numbers that are not in the provided text or the paper.";
}
async function summarise(card, p, deep) {
  const key = p.key || p.id, a = aid(p);
  if (deep && !a) { toast("No arXiv version to read"); return; }
  if (!p.abstract && !deep) { toast("No abstract yet – try Read full paper"); }
  if (AI[key] && !deep && !$("[data-ai]", card)) { $(".acts", card).before(htmlEl(aiHTML(key))); typeset(card); return; }
  $("[data-ai]", card)?.remove();
  const box = htmlEl(`<div class="ai-box loading" data-ai><span class="pulse"></span>${deep ? "Reading the full paper on arXiv…" : "Summarising…"}</div>`);
  $(".acts", card).before(box);
  try {
    const user = `Summarise this paper.\n\nTitle: ${p.title}\nAuthors: ${p.authors.slice(0, 12).join(", ")}\n${a ? `arXiv: ${a} [${(p.cats || []).join(", ")}]` : ""}${p.jref ? `\nPublished: ${p.jref}` : ""}\nAbstract: ${p.abstract || "(not available)"}` +
      (p.comment ? `\nComment: ${p.comment}` : "") +
      (deep ? `\n\nRead the paper itself before answering: fetch https://arxiv.org/html/${a} (or https://arxiv.org/abs/${a} if the HTML version is missing). Base key_points on the body of the paper.` : "");
    const out = await ask({ system: systemPrompt(), user, schema: SUMMARY_SCHEMA, effort: deep ? "medium" : "low", fetchUrls: deep });
    AI[key] = { ...out, deep, by: aiName(), at: Date.now() }; saveAI();
    const nu = htmlEl(aiHTML(key)); box.replaceWith(nu); typeset(nu);
  } catch (err) {
    box.className = "ai-box err"; box.innerHTML = esc(aiError(err)) + (err.nokey ? ` <a href="#settings">Open Settings</a>` : "");
  }
}
const BRIEF_SCHEMA = {
  type: "object", additionalProperties: false, required: ["overview", "picks"],
  properties: {
    overview: { type: "string", description: "3-5 sentences: what today's papers are about, the main threads, anything notable." },
    picks: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "why"],
      properties: { id: { type: "string" }, why: { type: "string" } } }, description: "Up to 5 papers worth reading first, with one sentence each." },
  },
};
async function briefMe(day, papers, box) {
  box.hidden = false;
  box.innerHTML = `<span class="pulse"></span><span class="muted">Reading today's papers…</span>`;
  try {
    const list = papers.slice(0, 60).map((p) => `[${p.id}] ${p.title} | tags: ${(p.tags || []).join(", ")} | match ${p.match || 0}\n  Aim: ${p.summary.aim}\n  Result: ${p.summary.result}`).join("\n");
    const out = await ask({ system: systemPrompt(), effort: "low", schema: BRIEF_SCHEMA,
      user: `Give me a morning briefing for the arXiv papers submitted on ${day}. Favour papers that match my research.\n\n${list}` });
    AI["brief:" + day] = { ...out, by: aiName() }; saveAI();
    renderBriefing(box, day);
  } catch (err) {
    box.innerHTML = `<span style="color:var(--bad)">${esc(aiError(err))}</span>${err.nokey ? ` <a href="#settings">Open Settings</a>` : ""}`;
  }
}
function renderBriefing(box, day) {
  const b = AI["brief:" + day];
  if (!b) return;
  box.hidden = false;
  box.innerHTML = `<div class="bh"><span class="kicker">Morning briefing · ${esc(b.by || "Claude")}</span><button class="act" data-rebrief>Refresh</button></div>
    <p>${esc(b.overview)}</p>
    <ol>${b.picks.map((x) => { const p = paper(x.id); return p ? `<li><a href="#" data-jump="${x.id}">${esc(p.title)}</a> — ${esc(x.why)}</li>` : ""; }).join("")}</ol>`;
  typeset(box);
}
/* "Ask Claude": open claude.ai with the question prefilled; works with any Claude account (free or paid), no API key */
const CLAUDE_URL = (prompt) => "https://claude.ai/new?q=" + encodeURIComponent(prompt.slice(0, 6000));
function paperPrompt(p) {
  const a = aid(p);
  // the arXiv number leads the message so claude.ai names the chat after it (easy to find later)
  const head = a ? `arXiv:${a}${p.title ? ` · ${p.title.replace(/\s+/g, " ").slice(0, 80)}` : ""}\n(Please title this chat "arXiv:${a}".)\n\n` : "";
  return head + `Help me understand this physics paper. Give its main theme, the key results (with numbers where the abstract has them), the methods/frameworks used, and open questions it raises.\n\n` +
    `Title: ${p.title}\nAuthors: ${(p.authors || []).slice(0, 10).join(", ") || p.au || ""}\n${a ? `arXiv: https://arxiv.org/abs/${a}\n` : ""}${p.jref ? `Published: ${p.jref}\n` : ""}` +
    `${p.abstract ? `Abstract: ${p.abstract}` : ""}`;
}
const htmlEl = (h) => { const t = document.createElement("div"); t.innerHTML = h.trim(); return t.firstElementChild; };
document.addEventListener("click", (e) => {
  const j = e.target.closest("[data-jump]");
  if (!j) return;
  e.preventDefault();
  const el = $(`[data-id="${j.dataset.jump}"]`);
  if (el) { if (el.matches(".brief")) el.click(); const t = $(`[data-id="${j.dataset.jump}"]`); t.scrollIntoView({ behavior: "smooth", block: "start" }); }
});

/* ---------------------------------------------------------------- routing */
function parseHash() { const [t, q] = location.hash.slice(1).split("?"); return { tab: t || "today", q: Object.fromEntries(new URLSearchParams(q || "")) }; }
function go(tab, q) {
  const qs = q ? new URLSearchParams(Object.entries(q).filter(([, v]) => v !== "" && v != null && v !== false)).toString() : "";
  const h = "#" + tab + (qs ? "?" + qs : "");
  if (location.hash === h) route(); else location.hash = h;
}
const VIEWS = { today: renderToday, foryou: renderForYou, people: renderPeople, topic: renderTopic, published: renderPublished, library: renderLibrary, trends: renderTrends, search: renderSearch, settings: renderSettings, admin: renderAdmin, jobs: renderJobs, conferences: renderConferences, about: renderAbout, notebook: (q, el) => renderNotebook(q, el) };
let lastTab = null;
function route() {
  const { tab, q } = parseHash();
  let t = VIEWS[tab] ? tab : "today";
  if (ADMIN_TABS.has(t) && !ADMIN && document.documentElement.classList.contains("app-mode")) return appKeyProblem(t); // inside the Android app: say what is wrong, not the web login
  if (ADMIN_TABS.has(t) && !ADMIN) t = "admin"; // private sections: ask for the key
  $$(".view").forEach((v) => (v.hidden = v.id !== "v-" + t));
  $$(".rail a[data-tab]").forEach((a) => a.classList.toggle("active", a.dataset.tab === t));
  { const on = $(".rail a[data-tab].active"), bar = on && on.parentElement; if (bar && bar.scrollWidth > bar.clientWidth + 2) { const l = on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2; bar.scrollTo({ left: Math.max(0, l), behavior: "smooth" }); } }
  if (lastTab !== t) window.scrollTo(0, 0);
  lastTab = t;
  VIEWS[t](q, $("#v-" + t));
}
window.addEventListener("hashchange", route);
/* warning on the Jobs page when the list is out of date or a source failed */
function jobsWarn(J) {
  const t = Date.parse(String(J?.updated || "").replace(" UTC", "Z").replace(" ", "T"));
  const hrs = isNaN(t) ? 1e9 : (Date.now() - t) / 36e5;
  const msgs = [];
  if (hrs > 12) msgs.push(`This job list has not been refreshed for ${hrs > 48 ? Math.floor(hrs / 24) + " days" : Math.round(hrs) + " hours"} (it normally updates every 2 hours). The automatic update is probably missing its key: open the arxiv_radar repository on GitHub, then Settings → Secrets and variables → Actions, and check LIBRARY_TOKEN.`);
  if (J?.failed?.length) msgs.push(`At the last update these sources could not be reached, so their previous ads are shown: ${esc(J.failed.join("; "))}.`);
  return msgs.length ? `<div class="jobs-warn" role="alert">${msgs.map((m) => `<p>⚠ ${m}</p>`).join("")}</div>` : "";
}

/* Notebook inside the Android app without a working owner key: explain it in the app's terms. */
function appKeyProblem(t) {
  $$(".view").forEach((v) => (v.hidden = v.id !== "v-" + t));
  let rejected = false; try { rejected = sessionStorage.getItem("ar-key-rejected") === "1"; } catch {}
  $("#v-" + t).innerHTML = `<header class="nb-head"><h1 class="h-page">Notebook</h1></header>
    <div class="nb-block">${rejected
      ? `<p><b>GitHub no longer accepts the key saved in the app.</b> GitHub keys expire after the time chosen when they were made, so this one has most likely run out. The app's other tabs keep showing what they saved earlier, which is why only the Notebook shows this.</p>
         <p>To fix it: on GitHub make a new fine-grained key with the same settings as before (only the repository <code>arxiv_radar_library</code>, Contents: Read and write). Then in the app open Settings (the sliders icon at the top of For you or Explore), tap <b>Log out</b> under Owner login, paste the new key and tap <b>Log in</b>. Then come back to this tab.</p>`
      : `<p><b>The app did not hand over your owner key.</b></p><p>In the app open Settings (the sliders icon at the top of For you or Explore) and check Owner login. If it says you are logged in, tap <b>Log out</b> and log in again with your GitHub key, then come back to this tab.</p>`}
    </div>`;
}

/* ---------------------------------------------------------------- TODAY */
function pickHTML(p, label, area) {
  const k = area || p.topics[0];
  return `<div class="pick" data-jump="${p.key || p.id}"><span class="dot" style="--c:${ac(k)}"></span><span class="pt">${esc(p.title)}</span>
    <span class="pm">${esc(label || AREA_NAME[k])}${isMatch(p) ? ", for you" : ""}</span></div>`;
}
function eventDisplay(ps) {
  const C = 94, R1 = 30, R2 = 60, R3 = 88, ORDER = [...AREAS, "other"];
  const groups = ORDER.map((a) => ps.filter((p) => (AREAS.includes(p.topics[0]) ? p.topics[0] : "other") === a)).filter((g) => g.length);
  const n = ps.length || 1, gap = 0.05;
  let ang = -Math.PI / 2, i = 0, paths = "";
  const hash = (t) => { let h = 7; for (const ch of t) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h; };
  for (const g of groups) {
    const span = Math.max(0.16, (2 * Math.PI - gap * groups.length) * (g.length / n));
    g.forEach((p, k) => {
      const a = ang + span * ((k + 0.5) / g.length), h = hash(p.id || p.title), fy = isMatch(p);
      const L = fy ? R3 - 2 : 40 + (h % 1000) / 1000 * 36;
      const bend = ((h >> 3) % 2 ? 1 : -1) * (0.18 + ((h >> 5) % 100) / 100 * 0.22) * L;
      const ex = C + L * Math.cos(a), ey = C + L * Math.sin(a);
      const mx = C + (L / 2) * Math.cos(a) - bend * Math.sin(a) * 0.5, my = C + (L / 2) * Math.sin(a) + bend * Math.cos(a) * 0.5;
      const area = AREAS.includes(p.topics[0]) ? p.topics[0] : "other";
      paths += `<path class="trk${fy ? " fy" : ""}" d="M${C} ${C}Q${mx.toFixed(1)} ${my.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}" stroke="${ac(area)}" style="--len:${Math.ceil(L * 1.15)};--i:${i++}" data-jump="${esc(p.key || p.id)}" tabindex="0"><title>${esc(AREA_NAME[area] || "Other")}: ${esc(p.title)}</title></path>`;
    });
    ang += span + gap;
  }
  return `<div class="evd-wrap"><svg class="evd" viewBox="0 0 188 188" role="img" aria-label="Today's papers drawn as tracks from a collision vertex, coloured by research area">
      <circle class="ring" cx="${C}" cy="${C}" r="${R3}"/><circle class="ring" cx="${C}" cy="${C}" r="${R2}"/><circle class="ring inner" cx="${C}" cy="${C}" r="${R1}"/>${paths}<circle class="vtx" cx="${C}" cy="${C}" r="3.2"/></svg>
    <div class="evd-cap">${ps.length} papers as tracks, coloured by area${ADMIN ? "; long ones are for you" : ""}. Tap one to jump to it.</div></div>`;
}
async function renderToday(q, el) {
  const LD = S.listDays;
  const day = LD.includes(q.d) ? q.d : LD.at(-1);
  if (!day) { el.innerHTML = `<div class="empty">No data yet. Run the “Update arXiv data” workflow once.</div>`; return; }
  const ms = [prevMonth(day.slice(0, 7)), day.slice(0, 7)].filter((m) => S.months.includes(m));
  const arx = (await Promise.all(ms.map(getMonth))).flat().filter((p) => listedOf(p) === day);
  const i = LD.indexOf(day);
  const prevDay = LD[i - 1] || addDays(day, -1);
  const subDays = [...new Set(arx.map((p) => p.date))].sort();
  const citing = (S.citing?.papers || []).filter((c) => !c.self && c.date >= addDays(day, -6) && c.date <= day);
  // journal papers published since the previous listing (journals also publish at weekends)
  const pubAll = (await Promise.all([...new Set([prevDay.slice(0, 7), day.slice(0, 7)])].filter((m) => S.pubMonths.includes(m)).map(getPub))).flat();
  const pubDay = pubAll.filter((x) => x.date > prevDay && x.date <= day).sort((a, b) => (b.match || 0) - (a.match || 0));
  const kind = ["preprint", "cross", "published", "replaced"].includes(q.k) ? q.k : "";
  const everything = [...arx, ...pubDay];
  const dayK = { preprint: 0, cross: 0, published: 0 }; everything.forEach((p) => dayK[kindOf(p)]++);
  const papers = everything.filter((p) => !kind || kindOf(p) === kind);
  const fy = papers.filter(isMatch).sort((a, b) => b.match - a.match);
  const counts = {}; papers.forEach((p) => p.topics.forEach((t) => (counts[t] = (counts[t] || 0) + 1)));
  const tab = (q.a === "foryou" && !ADMIN ? "" : q.a) || (ADMIN && everything.some(isMatch) ? "foryou" : "all");
  const otherN = ms.reduce((n, m) => n + (S.stats[m]?.other_listed?.[day] || 0), 0) ||
    subDays.reduce((n, d) => n + (S.stats[d.slice(0, 7)]?.other_days?.[d] || S.arch?.other_days?.[d] || 0), 0);
  const fullAll = tab === "full" ? [...everything, ...(await Promise.all(ms.map(getOther))).flat().filter((p) => listedOf(p) === day),
    ...(await Promise.all(ms.map(getReplaced))).flat().filter((p) => approxListing(p.updated) === day)] : [];
  // kind counts follow the selected tab, so an empty combination shows 0 instead of looking broken
  const inTabOf = (p) => (tab === "foryou" ? isMatch(p) : tab === "all" || tab === "full" ? true : p.topics.includes(tab));
  const base = (tab === "full" ? fullAll : everything).filter(inTabOf);
  const kcount = { preprint: 0, cross: 0, published: 0, replaced: 0 }; base.forEach((p) => kcount[kindOf(p)]++);
  const inTab = base.filter((p) => !kind || kindOf(p) === kind);
  const subc = {};
  if (tab === "full") inTab.forEach((p) => (subc[p.primary] = (subc[p.primary] || 0) + 1));
  else inTab.forEach((p) => (p.tags || []).forEach((t) => (subc[t] = (subc[t] || 0) + 1)));
  const sub = q.t && subc[q.t] ? q.t : "";
  // Full arXiv keeps arXiv's own listing order: new submissions, then cross-lists (then journal papers), each by arXiv number
  // sections as on arXiv: new submissions (hep-ph, hep-ex, hep-lat), cross-lists, replacements; journal papers last
  const SEC = ["hep-ph", "hep-ex", "hep-lat"];
  const SEC_NAME = ["New submissions · hep-ph", "New submissions · hep-ex", "New submissions · hep-lat", "Cross-lists", "Replacements"];
  const secOf = (p) => { const k = kindOf(p); return k === "published" ? 9 : k === "replaced" ? 4 : k === "cross" ? 3 : Math.max(0, SEC.indexOf(p.primary)); };
  const arxivOrder = (a, b) => secOf(a) - secOf(b) || String(aid(a) || a.id).localeCompare(String(aid(b) || b.id), undefined, { numeric: true });
  const list = inTab.filter((p) => !sub || (tab === "full" ? p.primary === sub : (p.tags || []).includes(sub)))
    .sort(tab === "full" ? arxivOrder : (a, b) => (tab === "all" ? prio(a) - prio(b) : 0) || (b.match || 0) - (a.match || 0) || (tab in (b.scores || {}) ? b.scores[tab] - a.scores[tab] : 0));
  // best paper per area: suggestions beyond the main interest
  const used = new Set();
  const picks = AREAS.map((k) => {
    const p = papers.filter((x) => x.topics.includes(k) && !used.has(x.id)).sort((a, b) => (b.match || 0) - (a.match || 0) || (b.scores[k] || 0) - (a.scores[k] || 0))[0];
    if (p) used.add(p.id);
    return p ? { p, k } : null;
  }).filter(Boolean);
  const nav = (o) => go("today", { d: day, a: tab, t: sub, k: kind, ...o });
  const tabBtn = (k, label, n, dot) => `<button data-a="${k}" class="${tab === k ? "on" : ""}">${dot ? `<span class="dot" style="--c:${ac(k)}"></span>` : ""}${label}<span class="c">${n}</span></button>`;

  el.innerHTML = `
    <header class="head"><div class="today-hero"><div><div class="head-row">
      <div><div class="kicker">Today on arXiv: hep-ph, hep-ex and hep-lat</div>
        <h1 class="h-date">${fmtDay(day)} ${day.slice(0, 4)}</h1>
        <p class="feedhead" style="margin:-.3rem 0 .5rem">arXiv listing of this day, as on arxiv.org/list/…/new${subDays.length ? ` · submitted ${subDays.map((d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })).join(", ")} (deadline 14:00 ET)` : ""} · data updated ${esc(ago(S.index.updated))}</p>
        <div class="stats"><span><b>${dayK.preprint}</b> preprints</span><span><b>${dayK.cross}</b> cross-lists</span><span><b>${dayK.published}</b> published</span>${ADMIN ? `<span><b>${fy.length}</b> for you</span>` : ""}${citing.length ? `<span><b>${citing.length}</b> citing you</span>` : ""}</div></div>
      <div class="toolbar" style="margin:0">
        <button class="icon-btn" data-day="${LD[i - 1] || ""}" ${i > 0 ? "" : "disabled"} aria-label="Previous listing">${ICON.left}</button>
        <select class="input" id="daySel" aria-label="Choose listing day">${[...LD].reverse().slice(0, 150).map((d) => `<option value="${d}" ${d === day ? "selected" : ""}>${d}</option>`).join("")}</select>
        <button class="icon-btn" data-day="${LD[i + 1] || ""}" ${i < LD.length - 1 ? "" : "disabled"} aria-label="Next listing">${ICON.right}</button>
        <button class="btn" id="syncBtn" title="Get the newest data">↻ Sync</button>
        <button class="btn accent" id="briefBtn">${ICON.ai}Brief me</button>
      </div></div></div>${eventDisplay(arx)}</div></header>
    <div class="layout">
      <div>
        <div class="tabs-area" id="areaTabs">${ADMIN ? tabBtn("foryou", "For you", fy.length) : ""}${tabBtn("all", "All", papers.length)}${AREAS.map((k) => tabBtn(k, AREA_NAME[k], counts[k] || 0, true)).join("")}${tabBtn("full", "Full arXiv", papers.length + otherN)}</div>
        <div class="kindbar" id="kindBar">${[["", "All", base.length], ["preprint", "Preprints", kcount.preprint], ["cross", "Cross-lists", kcount.cross], ...(tab === "full" ? [["replaced", "Replacements", kcount.replaced]] : []), ["published", "Published", kcount.published]]
          .map(([k, l, n]) => `<button data-k="${k}" class="${kind === k ? "on" : ""}">${k ? `<span class="kind kind-${k}"></span>` : ""}${l}<span class="c">${n}</span></button>`).join("")}</div>
        ${tab === "full" ? `<p class="feedhead">Every paper of the day in arXiv order: new submissions (hep-ph, hep-ex, hep-lat), then cross-lists, then replacements, each by arXiv number. Your suggestions stay in “For you”.</p>` : ""}
        ${Object.keys(subc).length > 1 ? `<div class="subchips">${(() => { const all = Object.entries(subc).sort((a, b) => b[1] - a[1]).slice(0, 16), top = all.slice(0, 6), more = all.slice(6).filter(([t]) => t !== sub);
          const chip = ([t, n], hide) => `<span class="chip ${sub === t ? "on" : ""} ${hide ? "more-t" : ""}" data-sub="${esc(t)}" ${hide ? "hidden" : ""}>${esc(t)} <span class="c">${n}</span></span>`;
          const sel = sub && !top.some(([t]) => t === sub) ? all.filter(([t]) => t === sub).map((x) => chip(x)) : [];
          return top.map((x) => chip(x)).join("") + sel.join("") + more.map((x) => chip(x, true)).join("") + (more.length ? `<button class="link" id="moreTags">+${more.length} more</button>` : ""); })()}</div>` : ""}
        <div class="briefing" id="briefBox" hidden></div>
        ${(tab === "full" ? (() => { let last = -1; return list.map((p) => { const sc = secOf(p); const h = sc !== last ? `<div class="daygroup">${sc === 9 ? "Published in journals" : SEC_NAME[sc]}</div>` : ""; last = sc; return h + paperHTML(p); }).join(""); })() : list.map((p) => paperHTML(p)).join("")) || `<div class="empty">${kind
          ? `No ${KIND_PLURAL[kind]} ${tab === "foryou" ? "match your profile" : tab === "all" ? "" : "in " + esc(AREA_NAME[tab] || "Full arXiv")} on this day.${dayK[kind] ? ` <a href="#" data-goto="today?d=${day}&a=all&k=${kind}">Show all ${dayK[kind]} ${KIND_PLURAL[kind]} of the day</a>` : ""}`
          : tab === "foryou" ? "Nothing matched your profile today. Try another area." : "No papers here today."}</div>`}
      </div>
      <aside>
        ${picks.length ? `<div class="panel"><h2>Suggested across your areas</h2>${picks.map(({ p, k }) => pickHTML(p, AREA_NAME[k], k)).join("")}</div>` : ""}
        ${citing.length ? `<div class="panel"><h2>Citing your work<span class="n"><a href="#foryou?tab=cited">all</a></span></h2>${citing.slice(0, 4).map((c) => `<div class="pick" style="cursor:auto"><span class="dot" style="--c:var(--accent)"></span><a class="pt" href="${c.id ? "https://arxiv.org/abs/" + c.id : "https://inspirehep.net/literature/" + c.inspire}" target="_blank" rel="noopener">${esc(c.title)}</a><span class="pm">cites ${esc(c.refers.join(", "))}</span></div>`).join("")}</div>` : ""}
        ${pubDay.length ? `<div class="panel"><h2>Just published<span class="n"><a href="#published">all</a></span></h2>${pubDay.slice(0, 5).map((p) => `<div class="pick" style="cursor:auto"><span class="dot" style="--c:${ac(p.topics[0])}"></span><a class="pt" href="${aid(p) ? "https://arxiv.org/abs/" + aid(p) : "https://doi.org/" + p.doi}" target="_blank" rel="noopener">${esc(p.title)}</a><span class="pm">${esc(p.jref || p.pub)}</span></div>`).join("")}</div>` : ""}
      </aside>
    </div>`;
  typeset(el);
  $$("[data-day]", el).forEach((b) => (b.onclick = () => b.dataset.day && go("today", { d: b.dataset.day, a: tab, k: kind })));
  $("#daySel", el).onchange = (e) => go("today", { d: e.target.value, a: tab, k: kind });
  $$("#areaTabs button", el).forEach((b) => (b.onclick = () => nav({ a: b.dataset.a, t: "" })));
  $$("#kindBar button", el).forEach((b) => (b.onclick = () => nav({ k: b.dataset.k, t: "" })));
  if ($("#moreTags", el)) $("#moreTags", el).onclick = (e) => { $$(".more-t", el).forEach((x) => (x.hidden = false)); e.target.remove(); };
  $$(".subchips [data-sub]", el).forEach((c) => (c.onclick = (e) => { e.stopPropagation(); nav({ t: sub === c.dataset.sub ? "" : c.dataset.sub }); }));
  $$(".pick[data-jump]", el).forEach((pk) => (pk.onclick = (e) => {
    e.preventDefault(); e.stopPropagation();
    const id = pk.dataset.jump, card = $(`.p[data-id="${id}"]`, el);
    if (card) card.scrollIntoView({ behavior: "smooth", block: "center" });
    else { const p = paper(id); nav({ a: p.topics[0], t: "" }); setTimeout(() => $(`.p[data-id="${id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 350); }
  }));
  $("#syncBtn", el).onclick = () => syncNow();
  const box = $("#briefBox", el);
  renderBriefing(box, day);
  const ordered = [...papers].sort((a, b) => (b.match || 0) - (a.match || 0));
  $("#briefBtn", el).onclick = () => briefMe(day, ordered, box);
  box.onclick = (e) => { if (e.target.closest("[data-rebrief]")) briefMe(day, ordered, box); };
}
function citeRow(c) {
  return `<div class="mini"><a class="tt" href="${c.id ? "https://arxiv.org/abs/" + c.id : "https://inspirehep.net/literature/" + c.inspire}" target="_blank" rel="noopener">${esc(c.title)}</a>${c.self ? '<span class="self">self</span>' : ""}
    <div class="mm">${esc(c.authors.slice(0, 3).map((a) => a.split(",")[0]).join(", "))}${c.n_authors > 3 ? " et al." : ""} · ${c.date} · cites ${c.refers.map((r) => `<a href="https://arxiv.org/abs/${r}" target="_blank" rel="noopener" title="${esc(S.citing.titles[r] || "")}">${r}</a>`).join(", ")}</div></div>`;
}

/* ---------------------------------------------------------------- date range control */
const RANGES = [["7", "1 week"], ["14", "2 weeks"], ["30", "1 month"], ["90", "3 months"], ["180", "6 months"], ["365", "1 year"], ["all", "All time"], ["custom", "Custom"]];
function readRange(q, latest, def = "14") {
  const r = RANGES.some(([k]) => k === q.r) ? q.r : def;
  const isDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x || "");
  if (r === "custom") {
    let from = isDate(q.from) ? q.from : addDays(latest, -29), to = isDate(q.to) ? q.to : latest;
    if (from > to) [from, to] = [to, from];
    return { r, from, to };
  }
  if (r === "all") return { r, from: (S.months[0] || latest.slice(0, 7)) + "-01", to: latest };
  return { r, from: addDays(latest, -(+r - 1)), to: latest };
}
function rangeHTML(rg, id) {
  return `<div class="range" id="${id}"><div class="seg">${RANGES.map(([k, l]) => `<button data-r="${k}" class="${rg.r === k ? "on" : ""}">${l}</button>`).join("")}</div>
    ${rg.r === "custom" ? `<span class="custom"><label class="field">From<input class="input" type="date" data-f="from" value="${rg.from}"></label><label class="field">To<input class="input" type="date" data-f="to" value="${rg.to}"></label></span>` : ""}</div>`;
}
function wireRange(el, id, rg, nav) {
  $$(`#${id} [data-r]`, el).forEach((b) => (b.onclick = () => nav(b.dataset.r === "custom" ? { r: "custom", from: rg.from, to: rg.to, n: "" } : { r: b.dataset.r, from: "", to: "", n: "" })));
  $$(`#${id} [data-f]`, el).forEach((i) => (i.onchange = () => nav({ r: "custom", from: $(`#${id} [data-f="from"]`, el).value, to: $(`#${id} [data-f="to"]`, el).value, n: "" })));
}
const spanDays = (a, b) => Math.round((new Date(b + "T12:00") - new Date(a + "T12:00")) / 864e5) + 1;
const monthsOf = (a, b) => S.months.filter((m) => m >= a.slice(0, 7) && m <= b.slice(0, 7));

/* ---------------------------------------------------------------- FOR YOU */
async function renderForYou(q, el) {
  const tab = ["matches", "cited", "people"].includes(q.tab) ? q.tab : "matches";
  const theme = q.theme || "";
  const rg = readRange(q, S.days.at(-1), q.win ? String(q.win) : "14");
  const since = rg.from, until = rg.to;
  const lite = spanDays(since, until) > 366; // long ranges: use the yearly index
  const all = lite
    ? (await Promise.all([...new Set(monthsOf(since, until).map((m) => m.slice(0, 4)))].map(getYear))).flat().filter((p) => p.date >= since && p.date <= until)
    : (await Promise.all(monthsOf(since, until).map(getMonth))).flat().filter((p) => p.date >= since && p.date <= until);
  const matches = all.filter(isMatch);
  const people = all.filter((p) => (p.watch || []).length).sort((a, b) => b.date.localeCompare(a.date));
  const cited = S.citing?.papers || [];
  const tcount = {}; matches.forEach((p) => (p.why || []).forEach((w) => (tcount[w] = (tcount[w] || 0) + 1)));
  const nav = (o) => go("foryou", { tab, r: rg.r, from: rg.r === "custom" ? rg.from : "", to: rg.r === "custom" ? rg.to : "", theme, ...o });

  let body = "";
  if (tab === "matches") {
    const list = matches.filter((p) => !theme || (p.why || []).includes(theme)).sort((a, b) => b.match - a.match || b.date.localeCompare(a.date));
    const n = +q.n || PAGE;
    body = `<div class="chips" style="margin:.4rem 0 .4rem">${(S.profile?.clusters || []).filter((c) => tcount[c]).sort((a, b) => tcount[b] - tcount[a])
      .map((c) => `<span class="chip ${theme === c ? "on" : ""}" data-theme="${esc(c)}" title="${esc(c)}">${esc(THEME_SHORT(c))} <span class="c">${tcount[c]}</span></span>`).join("")}</div>` +
      (list.slice(0, n).map((p) => (p.lite ? briefHTML(p) : paperHTML(p))).join("") || `<div class="empty">Nothing matched in this period.</div>`) +
      (list.length > n ? `<div class="pager"><button class="btn" id="more">Show more · ${list.length - n} left</button></div>` : "");
  } else if (tab === "cited") {
    body = `<p class="lede small" style="margin:.6rem 0">Papers since ${S.citing?.since || "—"} that cite your ${S.citing?.n_tracked || ""} papers (INSPIRE profile Subhajit.Kala.1). Self-citations are marked.</p>` +
      (cited.map(citeRow).join("") || `<div class="empty">No new citations in this period.</div>`);
  } else {
    body = `<p class="lede small" style="margin:.6rem 0">New papers by people in <code>WATCH_AUTHORS</code> (scripts/my_profile.py).</p>` +
      (people.slice(0, 60).map((p) => (p.lite ? briefHTML(p) : paperHTML(p))).join("") || `<div class="empty">${lite ? "Followed authors are tracked for ranges up to one year." : "No papers from people you follow in this period."}</div>`);
  }
  el.innerHTML = `<header class="head"><div class="kicker">Your radar</div><h1 class="h-page">For you</h1>
      <p class="lede">Papers matched to the research themes from your statement and INSPIRE record.</p></header>
    <div class="toolbar"><div class="seg" id="fyTabs">
      <button data-t="matches" class="${tab === "matches" ? "on" : ""}">Matches<span class="c">${matches.length}</span></button>
      <button data-t="cited" class="${tab === "cited" ? "on" : ""}">Cited you<span class="c">${cited.filter((c) => !c.self).length}</span></button>
      <button data-t="people" class="${tab === "people" ? "on" : ""}">People<span class="c">${people.length}</span></button></div>
      <span class="grow"></span>
    </div>
    ${tab === "cited" ? "" : `${rangeHTML(rg, "fyRange")}<p class="feedhead">${fmtD(since)} – ${fmtD(until)}${lite ? " · long range: compact list, open a paper for details" : ""}</p>`}
    <div class="cardlist">${body}</div>`;
  typeset(el);
  $$("#fyTabs button", el).forEach((b) => (b.onclick = () => nav({ tab: b.dataset.t, theme: "", n: "" })));
  wireRange(el, "fyRange", rg, nav);
  $$("[data-theme]", el).forEach((c) => (c.onclick = () => nav({ theme: theme === c.dataset.theme ? "" : c.dataset.theme })));
  if ($("#more", el)) $("#more", el).onclick = () => nav({ n: (+q.n || PAGE) + PAGE });
}

/* ---------------------------------------------------------------- TOPICS */
const EXTRA_TAGS = { eft: ["SMEFT", "LEFT", "HEFT", "HQET", "NRQCD", "SCET", "ChPT"], method: ["exp", "lattice", "global fit", "2-loop", "LCSR", "AI/ML"] };
// PDG only marks papers by the Particle Data Group, whose Review is not on arXiv: the page would always be empty
const HIDDEN_TOPICS = new Set(["PDG"]);
function topicGroups() {
  const g = {};
  (S.index.subtopics || []).forEach((t) => { const k = t.short || t.label; if (!HIDDEN_TOPICS.has(k)) (g[t.cat] = g[t.cat] || []).push(k); });
  g.eft = [...new Set([...EXTRA_TAGS.eft, ...(g.eft || [])])];
  g.method = EXTRA_TAGS.method;
  return g;
}
async function renderTopic(q, el) {
  const groups = topicGroups();
  const tag = q.tag === "ML" ? "AI/ML" : q.tag || ""; // the chip was called ML before; old links still work
  const sort = ["new", "cites", "match"].includes(q.sort) ? q.sort : "new";
  const area = AREAS.includes(q.area) ? q.area : "";
  const rg = readRange(q, S.days.at(-1), "all");
  const pick = /^\d{4}(-\d\d)?$/.test(q.y || "") ? q.y : "";  // a clicked year (YYYY) or month (YYYY-MM)
  const jonly = q.j === "1";
  const nav = (o) => go("topic", { tag, sort, area, r: rg.r, from: rg.r === "custom" ? rg.from : "", to: rg.r === "custom" ? rg.to : "", y: pick, j: jonly ? "1" : "", ...o });
  const picker = `<div class="topic-groups">${["exp", "expc", ...AREAS, "future", "method"].map((k) => groups[k]?.length ? `<div class="tg"><span class="tg-h">${k === "method" ? "Method / type" : k === "exp" ? "Experimental papers: flavour & precision" : k === "expc" ? "Experimental papers: colliders" : k === "future" ? "Future colliders & facilities" : `<span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}`}</span>
      <div class="chips">${[...new Set(groups[k])].map((t) => `<span class="chip ${t === tag ? "on" : ""}" data-pick="${esc(t)}">${esc(t)}</span>`).join("")}</div></div>` : "").join("")}</div>`;
  if (!tag) {
    el.innerHTML = `<header class="head"><div class="kicker">Topics</div><h1 class="h-page">Topics</h1><p class="lede">Pick a topic to see all its papers over any period, from one week to all time.</p></header>${picker}`;
    $$("[data-pick]", el).forEach((c) => (c.onclick = () => go("topic", { tag: c.dataset.pick, r: "all" })));
    return;
  }
  el.innerHTML = `<header class="head"><div class="kicker">Topic</div><h1 class="h-page">${esc(tag)}</h1><div class="stats" id="tStats"><span>Loading…</span></div></header>
    <details class="topic-pick"><summary>Change topic</summary>${picker}</details>
    ${rangeHTML(rg, "tRange")}
    <div class="toolbar"><div class="seg" id="tSort">${[["new", "Newest"], ["cites", "Most cited"], ["match", "Best for you"]].map(([k, l]) => `<button data-s="${k}" class="${sort === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div class="chips">${AREAS.map((k) => `<span class="chip ${area === k ? "on" : ""}" data-ar="${k}"><span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}</span>`).join("")}</div>
      <span class="chip ${jonly ? "on" : ""}" id="tJ" title="Only papers published in a journal">Published only</span>
      <span class="grow"></span><button class="btn" id="tBib">BibTeX</button><button class="btn" id="tLink">Copy link</button></div>
    <div id="tChart"></div><div id="tList"><div class="loading">Loading…</div></div><div class="pager" id="tPager"></div>`;
  $$("[data-pick]", el).forEach((c) => (c.onclick = () => nav({ tag: c.dataset.pick, sort: "new", j: "", y: "", n: "" })));
  wireRange(el, "tRange", rg, nav);
  $$("#tSort [data-s]", el).forEach((b) => (b.onclick = () => nav({ sort: b.dataset.s, n: "" })));
  $$("[data-ar]", el).forEach((c) => (c.onclick = () => nav({ area: area === c.dataset.ar ? "" : c.dataset.ar, n: "" })));
  $("#tJ", el).onclick = () => nav({ j: jonly ? "" : "1", n: "" });
  const days = spanDays(rg.from, rg.to), lite = days > 366;
  const src = lite ? (await Promise.all([...new Set(monthsOf(rg.from, rg.to).map((m) => m.slice(0, 4)))].map(getYear))).flat()
    : (await Promise.all(monthsOf(rg.from, rg.to).map(getMonth))).flat();
  // a paper's card shows at most six tags; the topic page also counts the topics cut from the card
  const hasTopic = (p) => (p.tags || []).includes(tag) || (p.subtopics || []).some((x) => (S.shortOf[x] || x) === tag);
  const all = src.filter((p) => p.date >= rg.from && p.date <= rg.to && hasTopic(p) && (!area || p.topics.includes(area)) && (!jonly || jInfo(p)));
  const res = pick ? all.filter((p) => p.date.startsWith(pick)) : all;
  const sorters = { new: (a, b) => b.date.localeCompare(a.date), cites: (a, b) => (b.cites || 0) - (a.cites || 0), match: (a, b) => (b.match || 0) - (a.match || 0) };
  res.sort(sorters[sort]);
  const cites = res.reduce((n, p) => n + (p.cites || 0), 0), fy = res.filter(isMatch).length;
  const pubN = res.filter((p) => jInfo(p)).length;
  $("#tStats", el).innerHTML = `<span><b>${res.length.toLocaleString()}</b> papers</span><span><b>${pubN.toLocaleString()}</b> published</span>${ADMIN ? `<span><b>${fy}</b> for you</span>` : ""}<span><b>${cites.toLocaleString()}</b> citations</span><span>${pick ? (pick.length === 4 ? pick : fmtMonth(pick)) : `${fmtD(rg.from)} – ${fmtD(rg.to)}`}</span>`;
  // chart: per year for long ranges, per month otherwise
  const keyOf = lite ? (p) => p.date.slice(0, 4) : (p) => p.date.slice(0, 7);
  const keys = lite ? [...new Set(monthsOf(rg.from, rg.to).map((m) => m.slice(0, 4)))] : monthsOf(rg.from, rg.to);
  const cnt = {}; all.forEach((p) => (cnt[keyOf(p)] = (cnt[keyOf(p)] || 0) + 1));
  const mx = Math.max(1, ...keys.map((k) => cnt[k] || 0));
  $("#tChart", el).innerHTML = keys.length > 1 ? `<p class="muted small" style="margin:.2rem 0 .3rem">${pick ? `Showing ${pick.length === 4 ? pick : fmtMonth(pick)} only · <button class="link" id="tAllYears">show all ${lite ? "years" : "months"}</button>` : `Click a ${lite ? "year" : "month"} to see only its papers.`}</p>
    <div class="ycols">${keys.map((k) => `<button class="ycol ${pick === k ? "on" : ""} ${pick && pick !== k ? "dim" : ""}" data-y="${k}" title="${lite ? k : fmtMonth(k)}: ${cnt[k] || 0} papers · click to show only these">
      <span class="yn">${cnt[k] || ""}</span><span class="yb" style="height:${Math.max(cnt[k] ? 3 : 0, (100 * (cnt[k] || 0)) / mx)}%"></span><span class="yl">${lite ? "’" + k.slice(2) : fmtMon(k)}</span></button>`).join("")}</div>` : "";
  $$("#tChart [data-y]", el).forEach((b) => (b.onclick = () => nav({ y: pick === b.dataset.y ? "" : b.dataset.y, n: "" })));
  if ($("#tAllYears", el)) $("#tAllYears", el).onclick = () => nav({ y: "", n: "" });
  const n = +q.n || (lite ? 60 : PAGE);
  const orderTxt = { new: "newest first", cites: "most cited first", match: "best match for you first" }[sort];
  const plain = sort === "new" && !jonly;
  $("#tChart", el).insertAdjacentHTML("beforeend", `<p class="feedhead" style="margin:.2rem 0 .4rem">${res.length.toLocaleString()} papers · ${orderTxt}${jonly ? " · published only" : " · with and without journal"}${plain ? "" : ` · <button class="link" id="tPlain">show all, newest first</button>`}</p>`);
  if ($("#tPlain", el)) $("#tPlain", el).onclick = () => nav({ sort: "new", j: "", n: "" });
  $("#tList", el).innerHTML = res.slice(0, n).map((p) => (p.lite ? briefHTML(p) : paperHTML(p))).join("") || `<div class="empty">No papers tagged ${esc(tag)} in this period.</div>`;
  typeset($("#tList", el));
  $("#tPager", el).innerHTML = res.length > n ? `<button class="btn" id="tMore">Show more · ${(res.length - n).toLocaleString()} left</button>` : "";
  if ($("#tMore", el)) $("#tMore", el).onclick = () => nav({ n: n + (lite ? 60 : PAGE) });
  $("#tBib", el).onclick = () => download(`${tag.replace(/[^\w]+/g, "_")}.bib`, res.slice(0, 3000).map(localBib).join("\n\n"));
  $("#tLink", el).onclick = () => copy(location.href, "Link copied");
}

/* ---------------------------------------------------------------- PEOPLE */
let PEOPLE = null;
const flag = (cc) => (cc && cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : "🌐");
function donut(areas, size = 64) {
  const tot = Object.values(areas).reduce((a, b) => a + b, 0) || 1, r = 15.9155, C = 100;
  let off = 25, arcs = "";
  for (const k of [...AREAS, "other"]) {
    const v = areas[k] || 0; if (!v) continue;
    const pct = (100 * v) / tot;
    arcs += `<circle r="${r}" cx="21" cy="21" fill="none" stroke="${ac(k)}" stroke-width="6" stroke-dasharray="${pct.toFixed(2)} ${(C - pct).toFixed(2)}" stroke-dashoffset="${off.toFixed(2)}"><title>${esc(AREA_NAME[k] || k)}: ${Math.round(pct)}%</title></circle>`;
    off -= pct;
  }
  return `<svg class="donut" viewBox="0 0 42 42" width="${size}" height="${size}" aria-label="Share of papers by area"><circle r="${r}" cx="21" cy="21" fill="none" stroke="var(--soft)" stroke-width="6"/>${arcs}</svg>`;
}
const pctList = (areas, n = 3, first = []) => { const tot = Object.values(areas).reduce((a, b) => a + b, 0) || 1;
  const rank = (k) => (first.includes(k) ? first.indexOf(k) : 99);
  return Object.entries(areas).sort((a, b) => rank(a[0]) - rank(b[0]) || b[1] - a[1]).slice(0, Math.max(n, first.length)).map(([k, v]) => `<span><span class="dot" style="--c:${ac(k)}"></span>${esc(AREA_NAME[k] || k)} ${Math.round((100 * v) / tot)}%</span>`).join(""); };
// lifetime totals from INSPIRE (all papers, citations, h-index), fetched only for cards on screen, kept a week
const LIFE = lsGet("ar-life", {});
const lifeHTML = (bai) => { const L = bai && LIFE[bai]; return L ? `Lifetime: <b>${L[0].toLocaleString()}</b> papers · <b>${L[1].toLocaleString()}</b> citations · h-index <b>${L[2]}</b>` : bai ? `<span class="muted">Lifetime totals loading…</span>` : ""; };
let lifeQ = [], lifeBusy = 0, lifeObs = null;
function lifeLoad(el) {
  const bai = el.dataset.life; if (!bai) return;
  const L = LIFE[bai]; if (L && Date.now() - L[3] < 7 * 864e5) { el.innerHTML = lifeHTML(bai); return; }
  lifeQ.push(el); lifePump();
}
function lifePump() {
  while (lifeBusy < 2 && lifeQ.length) {
    const el = lifeQ.shift(), bai = el.dataset.life;
    if (LIFE[bai] && Date.now() - LIFE[bai][3] < 7 * 864e5) { el.innerHTML = lifeHTML(bai); continue; }
    lifeBusy++;
    fetch(`https://inspirehep.net/api/literature/facets?q=${encodeURIComponent("a " + bai)}&facet_name=citation-summary`).then((r) => r.json()).then((d) => {
      const a = d.aggregations.citation_summary;
      LIFE[bai] = [a.doc_count, Math.round(a.citations.buckets.all.citations_count.value), a["h-index"].value.all, Date.now()];
      lsSet("ar-life", LIFE);
      $$(`[data-life="${CSS.escape(bai)}"]`).forEach((x) => (x.innerHTML = lifeHTML(bai)));
    }).catch(() => { el.innerHTML = ""; }).finally(() => { lifeBusy--; setTimeout(lifePump, 250); });
  }
}
function watchLife(root) {
  if (!("IntersectionObserver" in window)) { $$("[data-life]", root).forEach(lifeLoad); return; }
  lifeObs = lifeObs || new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { lifeObs.unobserve(e.target); lifeLoad(e.target); } }), { rootMargin: "200px" });
  $$("[data-life]", root).forEach((x) => lifeObs.observe(x));
}
function personCard(x, first = []) {
  const [id, name, bai, inst, country, cc, role, n, cites, areas, tags, last] = x;
  return `<article class="person">
    <div class="pdonut">${donut(areas)}</div>
    <div class="pbody">
      <div class="pname">${ADMIN && PWATCH ? `<button class="pwatch ${PWATCH[id] ? "on" : ""}" data-w="${id}" title="${PWATCH?.[id] ? "Remove from watchlist" : "Add to watchlist"}">${PWATCH?.[id] ? "♥" : "♡"}</button>` : ""}<a href="https://inspirehep.net/authors/${id}" target="_blank" rel="noopener">${esc(name)}</a>${role ? `<span class="prole prole-${esc(role.split(" ")[0].toLowerCase())}">${esc(role)}</span>` : ""}</div>
      <div class="pinst">${flag(cc)} ${esc(inst || "Institution unknown")}${country ? ` · ${esc(country)}` : ""}</div>
      <div class="pshare">${pctList(areas, 3, first)}</div>
      <div class="ptags">${tags.map((t) => `<span class="t" data-tag="${esc(t)}">${esc(t)}</span>`).join("")}</div>
      <div class="plife" data-life="${esc(bai || "")}" data-aid="${id}">${lifeHTML(bai)}</div>
      <div class="pmeta">In your areas since ${esc(PEOPLE?.since?.slice(0, 4) || "")}: <b>${n}</b> papers · <b>${cites.toLocaleString()}</b> citations · last ${esc(last)}
        · <a href="https://inspirehep.net/authors/${id}" target="_blank" rel="noopener">INSPIRE profile</a>
        ${bai ? `· <a href="https://inspirehep.net/literature?sort=mostrecent&q=${encodeURIComponent("a " + bai)}" target="_blank" rel="noopener">all papers</a>` : ""}</div>
    </div></article>`;
}
async function renderPeople(q, el) {
  if (!PEOPLE) { el.innerHTML = `<div class="loading">Loading researchers…</div>`; try { [PEOPLE] = await Promise.all([getJSON("data/people.json"), ADMIN ? loadWatch().catch(() => { PWATCH = {}; }) : (PWATCH = null)]); } catch { el.innerHTML = `<div class="empty">The researcher directory is being built. It appears after the next weekly update.</div>`; return; } }
  // areas in the order you pick them: researchers are ranked by their share in the 1st, then the 2nd, ...
  const order = [...new Set((q.a || "").split(",").filter((a) => AREAS.includes(a)))];
  const c = q.c || "", role = q.r || "", text = (q.q || "").toLowerCase();
  const sort = q.s || (order.length ? "share" : "papers");
  const minPct = order.length ? (q.m === undefined || q.m === "" ? 25 : +q.m) : 0;
  const nav = (o) => go("people", { c, a: order.join(","), r: role, q: q.q || "", s: q.s || "", m: q.m ?? "", w: q.w || "", ...o });
  const all = PEOPLE.people;
  const ROLES = ["Faculty", "Junior faculty", "Postdoc", "PhD"];
  const share = (x, a) => { const tot = Object.values(x[9]).reduce((s, v) => s + v, 0) || 1; return (x[9][a] || 0) / tot; };
  const base = all.filter((x) => (!order.length || 100 * share(x, order[0]) >= minPct) && (!role || x[6] === role) &&
    (!text || (x[1] + " " + x[3] + " " + x[4]).toLowerCase().includes(text)));
  const head = `<header class="head"><div class="kicker">Researchers · INSPIRE</div><h1 class="h-page">People</h1>
      <p class="lede">${all.length.toLocaleString()} researchers with at least ${PEOPLE.min_papers} papers in the research areas (Flavor, EFT, Collider, Neutrino, DM &amp; Cosmo, AI/ML) since ${esc(PEOPLE.since)} (collaborations over ${PEOPLE.max_authors} authors left out). The area ring shows their work in the last 10 years; lifetime papers, citations and h-index come live from INSPIRE. Updated weekly.</p></header>
    ${ADMIN && PWATCH ? `<div class="toolbar"><div class="seg" id="pView"><button data-pv="" class="${q.w ? "" : "on"}">All researchers</button><button data-pv="1" class="${q.w ? "on" : ""}">♥ Watchlist<span class="c">${Object.keys(PWATCH || {}).length}</span></button></div></div>` : ""}
    <div class="toolbar"><input class="input" id="pQ" type="search" placeholder="Name, institution or country" value="${esc(q.q || "")}" style="flex:1;min-width:13rem">
      <select class="input" id="pSort"><option value="papers">Most papers</option><option value="cites">Most cited</option><option value="recent">Recently active</option>${order.length ? `<option value="share">By area share (${order.map((a) => AREA_NAME[a]).join(" → ")})</option>` : ""}</select></div>
    <div class="chips"><span class="muted small">Rank by area share:</span>${AREAS.map((k) => { const i = order.indexOf(k);
      return `<span class="chip ${i >= 0 ? "on" : ""}" data-pa="${k}" title="${i >= 0 ? "Remove" : "Add as priority " + (order.length + 1)}">${i >= 0 ? `<b class="ord">${i + 1}</b>` : `<span class="dot" style="--c:${ac(k)}"></span>`}${AREA_NAME[k]}</span>`; }).join("")}
      ${order.length ? `<label class="field inline">min ${esc(AREA_NAME[order[0]])} share<select class="input" id="pMin">${[0, 10, 25, 50, 75].map((v) => `<option value="${v}" ${v === minPct ? "selected" : ""}>${v ? "≥ " + v + "%" : "any"}</option>`).join("")}</select></label>
        <button class="link" id="pClear">clear</button>` : ""}</div>
    ${order.length ? `<p class="muted small" style="margin:.2rem 0 .6rem">Ranked by share of papers in ${order.map((a) => `<b>${esc(AREA_NAME[a])}</b>`).join(", then ")}${order.length < AREAS.length ? " (click more areas to break ties)" : ""}.</p>` : ""}
    <div class="toolbar"><div class="seg" id="pRole">${["", ...ROLES].map((r) => `<button data-r="${r}" class="${role === r ? "on" : ""}">${r || "All roles"}</button>`).join("")}</div></div>`;
  if (q.w && ADMIN && PWATCH) { // watchlist (owner only): watched researchers, their latest papers and your notes
    const byId = new Map(all.map((x) => [String(x[0]), x]));
    const ids = Object.keys(PWATCH).sort((a, b) => (PWATCH[b].added || "").localeCompare(PWATCH[a].added || ""));
    el.innerHTML = head + `<div class="sec"><h2>Watchlist</h2><span class="n">${ids.length} researchers · their new arXiv papers are marked as from people you follow</span></div>
      <div class="plist">${ids.map((id) => { const w = PWATCH[id], x = byId.get(id) || [+id, w.name, w.bai, w.institution, w.country, w.cc, w.role, 0, 0, {}, [], ""];
        return `<div class="pw-item" data-pw="${id}">${personCard(x)}<div class="pw-extra"><div class="pw-papers muted small" data-bai="${esc(x[2] || "")}">Loading latest papers…</div>
          <textarea class="input pw-note" placeholder="Notes (met at…, possible postdoc host, email sent…)" rows="${w.note ? 2 : 1}">${esc(w.note || "")}</textarea></div></div>`; }).join("")
        || `<div class="empty">Tap ♡ on any researcher to add them here.</div>`}</div>`;
    $$(".pw-papers", el).forEach(async (box) => {
      const bai = box.dataset.bai; if (!bai) { box.textContent = ""; return; }
      try {
        const d = await fetch(`https://inspirehep.net/api/literature?q=${encodeURIComponent("a " + bai)}&sort=mostrecent&size=3&fields=titles,arxiv_eprints,earliest_date,citation_count`).then((r) => r.json());
        box.innerHTML = "Latest: " + d.hits.hits.map((h) => { const m = h.metadata, ax = (m.arxiv_eprints || [])[0]?.value;
          return `<a href="${ax ? "https://arxiv.org/abs/" + ax : "https://inspirehep.net/literature/" + h.id}" target="_blank" rel="noopener">${esc(m.titles[0].title)}</a> (${esc((m.earliest_date || "").slice(0, 7))})`; }).join(" · ");
        typeset(box);
      } catch { box.textContent = ""; }
    });
    $$(".pw-note", el).forEach((t) => { let tn; t.oninput = () => { clearTimeout(tn); tn = setTimeout(() => { const id = t.closest("[data-pw]").dataset.pw; PWATCH[id].note = t.value; saveWatch([]); }, 600); }; });
  } else if (!c && !text) {
    // country overview
    const by = {};
    for (const x of base) { const k = x[4] || "Unknown"; const g = (by[k] = by[k] || { n: 0, cc: x[5], areas: {} }); g.n++; for (const [a, v] of Object.entries(x[9])) g.areas[a] = (g.areas[a] || 0) + v; }
    const rows = Object.entries(by).sort((a, b) => b[1].n - a[1].n);
    el.innerHTML = head + `<div class="sec"><h2>By country</h2><span class="n">${rows.length} countries · ${base.length.toLocaleString()} researchers${order.length ? ` · <button class="link" data-c="*">ranked list of all →</button>` : ""}</span></div>
      <div class="cgrid">${rows.map(([k, g]) => { const tot = Object.values(g.areas).reduce((a, b) => a + b, 0) || 1;
        return `<button class="ccard" data-c="${esc(k)}"><span class="cflag">${flag(g.cc)}</span><span class="cname">${esc(k)}</span><span class="cn">${g.n}</span>
          <span class="cbar">${[...AREAS, "other"].map((a) => g.areas[a] ? `<i style="width:${(100 * g.areas[a]) / tot}%;background:${ac(a)}" title="${esc(AREA_NAME[a] || a)} ${Math.round((100 * g.areas[a]) / tot)}%"></i>` : "").join("")}</span></button>`; }).join("")}</div>`;
  } else {
    const list = base.filter((x) => !c || c === "*" || (x[4] || "Unknown") === c);
    const bucket = (x, a) => Math.round(20 * share(x, a)); // 5% steps, so the next area decides among similar shares
    const byShare = (a, b) => { for (const k of order) { const d = bucket(b, k) - bucket(a, k); if (d) return d; } return share(b, order[0]) - share(a, order[0]) || b[7] - a[7]; };
    list.sort(sort === "share" && order.length ? byShare : sort === "cites" ? (a, b) => b[8] - a[8] : sort === "recent" ? (a, b) => b[11].localeCompare(a[11]) || b[7] - a[7] : (a, b) => b[7] - a[7] || b[8] - a[8]);
    const nShow = +q.n || 60;
    el.innerHTML = head + `<div class="sec">${c ? `<button class="link" id="pBack">← All countries</button><h2>${c === "*" ? "All countries" : `${flag((list[0] || [])[5])} ${esc(c)}`}</h2>` : `<h2>Results</h2>`}<span class="n">${list.length.toLocaleString()} researchers</span></div>
      <div class="plist">${list.slice(0, nShow).map((x) => personCard(x, order)).join("") || `<div class="empty">No researchers match.</div>`}</div>
      ${list.length > nShow ? `<div class="pager"><button class="btn" id="pMore">Show more · ${list.length - nShow} left</button></div>` : ""}`;
    if ($("#pBack", el)) $("#pBack", el).onclick = () => nav({ c: "", n: "" });
    if ($("#pMore", el)) $("#pMore", el).onclick = () => nav({ n: nShow + 60 });
  }
  $("#pSort", el).value = sort;
  $("#pSort", el).onchange = (e) => nav({ s: e.target.value, n: "" });
  let t; $("#pQ", el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => nav({ q: e.target.value.trim(), n: "" }), 400); };
  if (q.q) { const i = $("#pQ", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  $$("[data-pa]", el).forEach((b) => (b.onclick = () => { const k = b.dataset.pa; const o = order.includes(k) ? order.filter((x) => x !== k) : [...order, k]; nav({ a: o.join(","), s: o.length ? q.s || "" : "", n: "" }); }));
  if ($("#pMin", el)) $("#pMin", el).onchange = (e) => nav({ m: e.target.value, n: "" });
  if ($("#pClear", el)) $("#pClear", el).onclick = () => nav({ a: "", m: "", s: "", n: "" });
  $$("#pRole [data-r]", el).forEach((b) => (b.onclick = () => nav({ r: b.dataset.r, n: "" })));
  $$("#pView [data-pv]", el).forEach((b) => (b.onclick = () => nav({ w: b.dataset.pv, n: "" })));
  watchLife(el);
  $$("[data-w]", el).forEach((b) => (b.onclick = (e) => {
    e.preventDefault();
    const id = b.dataset.w, x = all.find((p) => String(p[0]) === id) || (PWATCH[id] ? [+id, PWATCH[id].name] : null);
    if (!x) return;
    toggleWatch(x);
    const on = !!PWATCH[id]; b.classList.toggle("on", on); b.textContent = on ? "♥" : "♡"; b.title = on ? "Remove from watchlist" : "Add to watchlist";
    const c = $("#pView [data-pv='1'] .c", el); if (c) c.textContent = Object.keys(PWATCH).length;
    if (q.w && !on) b.closest("[data-pw]")?.remove();
  }));
  $$("[data-c]", el).forEach((b) => (b.onclick = () => nav({ c: b.dataset.c, n: "" })));
}

/* ---- private JSON files that the page edits (owner only) ---- */
const jsonDec = (c) => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(c.replace(/\n/g, "")), (x) => x.charCodeAt(0))));
const jsonEnc = (o) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o, null, 1))));
/* Notebook slides and photos live in a second private repo (MEDIA_REPO) once the key can reach it;
   until then, and for older files, they stay in PRIV_REPO. Reads look in the slides repo first, then the library. */
const MEDIA_REPO = "SubhajitIITG/arxiv_radar_slides";
let MEDIA_ON = null;
function mediaOn() {
  if (!ADMIN) return Promise.resolve(false);
  return (MEDIA_ON ||= fetch(`https://api.github.com/repos/${MEDIA_REPO}`, { cache: "no-store", headers: ghHeaders(ADMIN.token) })
    .then((r) => { if (r.ok) return true; if (r.status !== 404 && r.status !== 403) MEDIA_ON = null; return false; })
    .catch(() => { MEDIA_ON = null; return false; }));
}
const isMedia = (path) => /^notebook\/(decks|img|queue)\//.test(path);
async function repoFor(path) { return isMedia(path) && (await mediaOn()) ? MEDIA_REPO : PRIV_REPO; }
async function readRepos(path) { const r = await repoFor(path); return r === PRIV_REPO ? [PRIV_REPO] : [r, PRIV_REPO]; }

async function privRead(path) {
  for (const repo of await readRepos(path)) {
    const r = await fetch(`https://api.github.com/repos/${repo}/contents/private/${path}`, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
    if (r.status === 404) continue;
    if (!r.ok) throw new Error(path + " " + r.status);
    const d = await r.json();
    return { data: jsonDec(d.content), sha: d.sha, repo };
  }
  return { data: null, sha: null, repo: null };
}
// repo: where the file was read from (so an update goes to the same place); new files go where repoFor says
async function privWrite(path, data, sha, message, repo) {
  repo = (sha && repo) || (await repoFor(path));
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/private/${path}`, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
    body: JSON.stringify({ message, content: jsonEnc(data), ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw await ghErr(r, r.status === 403 ? "This key cannot write to the private repo" : "Could not save (" + r.status + ")");
  return (await r.json()).content.sha;
}
// an error for a failed GitHub write; rate limits are marked retry, with how long GitHub asked us to wait
async function ghErr(r, msg) {
  const body = await r.text().catch(() => "");
  const limited = r.status === 429 || (r.status === 403 && (r.headers.get("x-ratelimit-remaining") === "0" || r.headers.has("retry-after") || /rate limit/i.test(body)));
  const wait = (+r.headers.get("retry-after") || 0) * 1000;
  return Object.assign(new Error(limited ? "GitHub asked to slow down" : msg), { status: r.status, retry: limited, wait });
}

/* ---- People watchlist (private/people_watch.json); watched people are also followed for new papers ---- */
let PWATCH = null, PWSHA = null, pwT = null;
async function loadWatch() { const { data, sha } = await privRead("people_watch.json"); PWATCH = data || {}; PWSHA = sha; }
let pwPending = [];
function saveWatch(changed) {
  pwPending.push(...changed);
  clearTimeout(pwT);
  pwT = setTimeout(async () => {
    changed = pwPending; pwPending = [];
    try {
      try { PWSHA = await privWrite("people_watch.json", PWATCH, PWSHA, "People: update watchlist"); }
      catch (e) { if (e.status !== 409 && e.status !== 422) throw e; const mine = PWATCH; await loadWatch(); PWATCH = { ...PWATCH, ...mine }; PWSHA = await privWrite("people_watch.json", PWATCH, PWSHA, "People: update watchlist"); }
      // follow their new arXiv papers too (profile: people you follow)
      if (changed.length) {
        const { data: prof, sha } = await privRead("profile.json");
        const set = new Set(prof.watch_authors || []);
        for (const [name, on] of changed) on ? set.add(name) : set.delete(name);
        prof.watch_authors = [...set];
        await privWrite("profile.json", prof, sha, "Profile: follow watched researchers");
      }
      toast("Watchlist saved");
    } catch (e) { toast(e.message); }
  }, 700);
}
let pwChanged = [];
function toggleWatch(x) {
  const [id, name, bai, inst, country, cc, role] = x;
  if (PWATCH[id]) { delete PWATCH[id]; pwChanged.push([name, false]); }
  else { PWATCH[id] = { name, bai, institution: inst, country, cc, role, added: new Date().toISOString().slice(0, 10), note: "" }; pwChanged.push([name, true]); }
  const ch = pwChanged; pwChanged = []; saveWatch(ch);
}

/* ---------------------------------------------------------------- ABOUT (public, static) */
function renderAbout(q, el) {
  const L = (href, t) => `<a class="mechip" href="${href}" target="_blank" rel="noopener">${t}</a>`;
  el.innerHTML = `<header class="head"><div class="kicker">About</div><h1 class="h-page">Flavor Radar</h1>
      <p class="lede">A daily research dashboard for high-energy physics: new hep-ph, hep-ex and hep-lat papers, sorted by research area, summarised, and followed into the journals.</p></header>
    <div class="about-grid">
      <section class="panel">
        <h2 class="about-h">What it does</h2>
        <ul class="about-list">
          <li><b>Today</b> – every paper of the latest arXiv listing, sorted into <b>Flavor</b>, <b>EFT</b>, <b>Collider</b>, <b>Neutrino</b>, <b>DM &amp; Cosmo</b> and <b>AI/ML</b>, with research tags (SMEFT, b→sℓℓ, 0νββ, …) and the abstract. Two to a row on wide screens. <b>Full arXiv</b> shows the whole listing in arXiv's own order.</li>
          <li><b>Topics</b> – everything with a given tag over any period, from 2000 to today.</li>
          <li><b>Published</b> – new papers in PRL, PRD, JHEP, EPJC, PLB and Nucl. Phys. B, back to 2010.</li>
          <li><b>Trends</b> – monthly hot topics and how research areas grow over time.</li>
          <li><b>Search</b> – titles, authors, arXiv numbers and tags across 26 years, with citation counts from INSPIRE.</li>
          <li><b>Ask Radar</b> – an optional AI assistant (Claude, Gemini or a model on your own computer) that answers questions from the database. It uses your own key, which stays in your browser.</li>
        </ul>
      </section>
      <section class="panel">
        <h2 class="about-h">Data &amp; updates</h2>
        <ul class="about-list">
          <li>Papers from the <a href="https://info.arxiv.org/help/api/" target="_blank" rel="noopener">arXiv API</a>; citations and authors from <a href="https://inspirehep.net" target="_blank" rel="noopener">INSPIRE-HEP</a>; journal records from <a href="https://www.crossref.org" target="_blank" rel="noopener">Crossref</a>.</li>
          <li>Updated automatically every 2 hours. Days follow arXiv's listings (14:00 ET deadline).</li>
          <li>Research areas and tags are assigned automatically from titles and abstracts, so the occasional paper may be sorted imperfectly.</li>
          <li>No accounts, no tracking. Your reading list and AI keys stay in your own browser.</li>
          <li>Open source: <a href="https://github.com/SubhajitIITG/arxiv_radar" target="_blank" rel="noopener">github.com/SubhajitIITG/arxiv_radar</a>. Suggestions and bug reports are welcome there.</li>
        </ul>
        <p class="muted small">Thank you to arXiv for use of its open access interoperability. Flavor Radar is an independent project, not affiliated with arXiv, INSPIRE-HEP or the journals.</p>
      </section>
    </div>
    <section class="me about-me">
      <div class="sec"><h2>Maintained by</h2></div>
      <div class="me-hero">
        <div class="me-avatar"><img src="assets/me.jpg" alt="Subhajit Kala" onerror="this.parentNode.textContent='SK'"></div>
        <div class="me-id"><div class="kicker">Research Scholar (PhD) · IIT Guwahati</div>
          <h1 class="me-name">Subhajit Kala</h1>
          <div class="me-aff">Indian Institute of Technology Guwahati · with <a href="https://inspirehep.net/authors/1041328" target="_blank" rel="noopener">Prof. Soumitra Nandi</a></div></div>
      </div>
      <p class="me-bio">I am a PhD scholar in high-energy physics, exploring physics beyond the Standard Model through effective field theories and phenomenology: SMEFT, top-quark interactions, electric dipole moments, dark-matter EFTs and flavour physics. I built Flavor Radar to keep up with the daily arXiv, and share it in case it helps others too.</p>
      <div class="me-links">${L("https://subhajitiitg.github.io/", "Homepage")}${L("https://inspirehep.net/authors/2704894", "INSPIRE-HEP")}${L("https://scholar.google.com/citations?user=iNGt4c4AAAAJ", "Google Scholar")}${L("https://orcid.org/0000-0001-5915-0212", "ORCID")}${L("https://github.com/SubhajitIITG", "GitHub")}</div>
    </section>`;
}

/* ---------------------------------------------------------------- JOBS (owner only) */
let JOBS = null, JTRACK = null, JSHA = null, jSaveT = null;
const JSTATUS = { saved: "Saved", applied: "Applied", interview: "Interview", offer: "Offer", rejected: "Rejected" };
const JMAIN = ["flavor", "eft", "collider", "neutrino", "cosmo"];
async function loadJobTrack() {
  const r = await fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/jobs_track.json`, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
  if (r.status === 404) { JTRACK = {}; JSHA = null; return; }
  const d = await r.json(); JSHA = d.sha;
  JTRACK = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(d.content.replace(/\n/g, "")), (c) => c.charCodeAt(0))));
}
function saveJobTrack() { // debounced write to the private repo
  clearTimeout(jSaveT);
  jSaveT = setTimeout(async () => {
    const put = () => fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/jobs_track.json`, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Jobs: update applications", ...(JSHA ? { sha: JSHA } : {}), content: btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(JTRACK, null, 1)))) }) });
    let r = await put();
    if (r.status === 409 || r.status === 422) { const mine = JTRACK; await loadJobTrack(); JTRACK = { ...JTRACK, ...mine }; r = await put(); }
    if (r.ok) { JSHA = (await r.json()).content.sha; toast("Saved"); } else toast(r.status === 403 ? "This key cannot write to the private repo" : "Could not save (" + r.status + ")");
  }, 800);
}
const LETTERS = { ajo: "Letters via AJO", email: "Letters by e-mail", interfolio: "Letters via Interfolio", portal: "Letters via institute portal", request: "Referee names now, letters later", check: "Letters: see the ad" };
function lettersTag(j) {
  const L = j.letters; if (!L) return "";
  return `<span class="lt lt-${L.via}" title="${esc(L.detail)}">✉ ${LETTERS[L.via] || L.via}${L.n ? ` · ${esc(L.n)}` : ""}</span>`;
}
const todayLocal = () => { const t = new Date(); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
// whole calendar days from today to d (local dates): on 30 Dec, 4 Jan is 5 days away and 30 Dec is 0 ("today")
const daysLeft = (d) => { if (!d) return null; const t = new Date(); return Math.round((new Date(d.slice(0, 10) + "T12:00") - new Date(t.getFullYear(), t.getMonth(), t.getDate(), 12)) / 864e5); };
function jobCard(j) {
  const t = JTRACK[j.id] || (j.also || []).map((k) => JTRACK[k]).find((x) => x && (x.status || x.note)) || {}, hl = j.areas.some((a) => JMAIN.includes(a)), dl = daysLeft(j.deadline);
  const main = j.areas.find((a) => JMAIN.includes(a)) || j.areas[0];
  return `<article class="job ${hl ? "hl" : ""}" style="${hl ? `--jc:${ac(main)}` : ""}" data-job="${esc(j.id)}">
    <div class="job-top"><span class="pill src">${j.source}${j.ajo ? " + AJO" : ""}</span>
      ${j.deadline ? `<span class="dl ${dl < 0 ? "past" : dl <= 7 ? "soon" : ""}">${dl < 0 ? "deadline passed" : dl === 0 ? "deadline today" : `${dl} day${dl === 1 ? "" : "s"} left`} · ${esc(fmtD(j.deadline))}</span>` : `<span class="dl">no deadline given</span>`}
      ${lettersTag(j)}${t.status ? `<span class="pill st st-${t.status}">${JSTATUS[t.status]}</span>` : ""}${t.status === "applied" && t.applied_on ? `<span class="muted small">applied ${esc(fmtD(t.applied_on))}</span>` : ""}</div>
    <h3 class="job-t">${esc(j.title)}</h3>
    <div class="job-m">${esc(j.institution)}${j.region ? ` · ${esc(j.region)}` : ""}${j.posted ? ` · posted ${esc(fmtD(j.posted))}` : ""}</div>
    <div class="job-tags">${j.areas.map((a) => `<span class="area"><span class="dot" style="--c:${ac(a)}"></span>${esc(AREA_NAME[a] || a)}</span>`).join("")}${(j.tags || []).map((x) => `<span class="t">${esc(x)}</span>`).join("")}${(j.why || []).length ? `<span class="match">for you</span>` : ""}</div>
    <p class="job-s">${esc(j.summary)}</p>
    ${j.letters && j.letters.via !== "ajo" && j.letters.via !== "check" ? `<div class="small job-lt">✉ ${esc(j.letters.detail.charAt(0).toUpperCase() + j.letters.detail.slice(1))}${j.letters.n ? ` (${esc(j.letters.n)} letters)` : ""}</div>` : ""}
    <div class="job-f muted small">${esc((j.fields || []).slice(0, 6).join(" · "))}${j.experiments?.length ? ` · ${esc(j.experiments.join(", "))}` : ""}${j.contact ? ` · contact: ${esc(j.contact)}` : ""}</div>
    <div class="job-a">
      <a class="btn" href="${esc(j.url)}" target="_blank" rel="noopener">Full details on ${j.source === "INSPIRE" ? "INSPIRE" : "AJO"} ↗</a>
      ${j.ajo ? `<a class="btn" href="${esc(j.ajo)}" target="_blank" rel="noopener">AJO ↗</a>` : ""}
      ${j.apply && j.apply !== j.url ? `<a class="btn" href="${esc(j.apply)}" target="_blank" rel="noopener">How to apply ↗</a>` : ""}
      <span class="grow"></span>
      <div class="seg jst">${Object.entries(JSTATUS).map(([k, v]) => `<button data-js="${k}" class="${t.status === k ? "on" : ""}">${v}</button>`).join("")}</div>
    </div>
    <textarea class="input job-note" data-jn placeholder="Notes (documents sent, referees, dates…)" rows="${t.note ? 3 : 1}">${esc(t.note || "")}</textarea>
  </article>`;
}
async function renderJobs(q, el) {
  if (!JOBS || q.reload) {
    el.innerHTML = `<div class="loading">Loading jobs…</div>`;
    try { [JOBS] = await Promise.all([privGet("jobs.json"), loadJobTrack()]); } catch { el.innerHTML = `<div class="empty">The job list is not ready yet. It is built with the next daily update.</div>`; return; }
  }
  const view = q.v === "track" ? "saved" : ["all", "mine", "saved", "applied"].includes(q.v) ? q.v : "mine";
  const area = AREAS.includes(q.a) ? q.a : "", src = ["INSPIRE", "AJO"].includes(q.s) ? q.s : "", reg = q.r || "", text = (q.q || "").toLowerCase();
  const past = q.p === "1", sort = q.o || "deadline", let_ = ["ajo", "separate"].includes(q.l) ? q.l : "";
  const nav = (o) => go("jobs", { v: view, a: area, s: src, r: reg, q: q.q || "", p: past ? "1" : "", o: sort === "deadline" ? "" : sort, l: let_, ...o });
  const all = JOBS.jobs, open = all.filter((j) => past || daysLeft(j.deadline) === null || daysLeft(j.deadline) >= 0);
  const inMine = (j) => j.areas.some((a) => JMAIN.includes(a)) || (j.why || []).length;
  const regions = [...new Set(all.flatMap((j) => (j.source === "INSPIRE" ? j.region.split(", ") : [j.region.split(", ").at(-1)])).filter(Boolean))].sort();
  let list = (view === "mine" ? open.filter(inMine) : open).filter((j) => (!area || j.areas.includes(area)) && (!src || j.source === src) &&
    (!reg || j.region.includes(reg)) && (!let_ || (let_ === "ajo" ? j.letters?.via === "ajo" : ["email", "interfolio", "portal", "request"].includes(j.letters?.via))) && (!text || (j.title + " " + j.institution + " " + j.summary + " " + j.region + " " + (j.tags || []).join(" ")).toLowerCase().includes(text)));
  list.sort(sort === "new" ? (a, b) => (b.posted || b.first_seen || "").localeCompare(a.posted || a.first_seen || "") : sort === "match" ? (a, b) => (b.match || 0) - (a.match || 0)
    : (a, b) => (a.deadline || "9999").localeCompare(b.deadline || "9999"));
  // an ad seen on both INSPIRE and AJO is one card (j.also lists the merged ids): count it once
  const alias = Object.fromEntries(JOBS.jobs.flatMap((j) => (j.also || []).map((k) => [k, j.id])));
  const isTr = (t) => t && (t.status || t.note);
  const tracked = Object.entries(JTRACK).filter(([id, t]) => isTr(t) && !(alias[id] && isTr(JTRACK[alias[id]])))
    .map(([id, t]) => [alias[id] || id, t]);
  const head = `<header class="head"><div class="kicker">Owner only · INSPIRE-HEP + AcademicJobsOnline</div><h1 class="h-page">Jobs</h1>
      <p class="lede">Open postdoc positions in hep-ph / hep-th from INSPIRE, and AcademicJobsOnline ads in your disciplines. Jobs in your areas (Flavor, EFT, Collider, Neutrino, DM) are highlighted. Updated with every data update · last ${esc(ago(JOBS.updated))}.</p></header>
    ${jobsWarn(JOBS)}<div class="toolbar"><div class="seg" id="jView">${[["mine", "In my areas", open.filter(inMine).length], ["all", "All jobs", open.length], ["saved", "★ Saved", tracked.filter(([, t]) => !["applied", "interview", "offer", "rejected"].includes(t.status)).length], ["applied", "Applied", tracked.filter(([, t]) => ["applied", "interview", "offer", "rejected"].includes(t.status)).length]]
      .map(([k, l, n]) => `<button data-v="${k}" class="${view === k ? "on" : ""}">${l}<span class="c">${n}</span></button>`).join("")}</div></div>`;
  if (view === "saved" || view === "applied") {
    // Saved (wishlist): earliest deadline first. Applied (and Interview / Offer / Rejected): newest application first.
    const today = new Date().toISOString().slice(0, 10);
    const dlOf = ([id, t]) => t.deadline_override || all.find((x) => x.id === id)?.deadline || t.snap?.deadline || "";
    const whenOf = ([, t]) => t.applied_on || t.updated || "";
    const isApplied = ([, t]) => ["applied", "interview", "offer", "rejected"].includes(t.status);
    const rows = tracked.filter((x) => (view === "applied") === isApplied(x)).sort(view === "applied" ? (a, b) => whenOf(b).localeCompare(whenOf(a)) : (a, b) => {
      const da = dlOf(a), db = dlOf(b), ka = !da ? 2 : da >= today ? 0 : 1, kb = !db ? 2 : db >= today ? 0 : 1;
      return ka - kb || (ka === 1 ? db.localeCompare(da) : da.localeCompare(db));
    });
    const up = rows.filter((x) => { const d = dlOf(x); return d && d >= today; }).length;
    const addBox = `<details class="addjob"><summary>+ Add a job by link</summary>
      <p class="muted small">For an ad that is not in the list (closed on INSPIRE, reposted, or from another site). INSPIRE links fill in the details; check the deadline if it was extended.</p>
      <div class="toolbar"><input class="input" id="ajUrl" placeholder="https://inspirehep.net/jobs/… or academicjobsonline.org/ajo/jobs/… or any link" style="flex:2;min-width:16rem"><button class="btn" id="ajFetch">Fill in</button></div>
      <div class="toolbar"><input class="input" id="ajTitle" placeholder="Position title" style="flex:2;min-width:14rem"><input class="input" id="ajInst" placeholder="Institution" style="flex:1;min-width:10rem">
        <label class="field inline">Deadline<input class="input" id="ajDl" type="date"></label>
        <select class="input" id="ajSt">${Object.entries(JSTATUS).map(([k, v]) => `<option value="${k}" ${k === (view === "applied" ? "applied" : "saved") ? "selected" : ""}>${v}</option>`).join("")}</select>
        <button class="btn accent" id="ajAdd">Add</button></div><p class="small muted" id="ajMsg"></p></details>`;
    el.innerHTML = head + addBox + (rows.length ? `<p class="feedhead">${rows.length} jobs · ${view === "applied" ? "newest application first" : `${up} with upcoming deadlines · earliest deadline first`}</p>` : "") + (rows.map(([id, t]) => {
      const j = all.find((x) => x.id === id);
      if (j) return jobCard(j);
      const d = t.snap?.deadline, dl = daysLeft(d);
      return `<article class="job" data-job="${esc(id)}"><div class="job-top"><span class="pill src">${esc(id.split(":")[0].toUpperCase())}</span>
          <span class="dl ${d && dl >= 0 ? (dl <= 7 ? "soon" : "") : "past"}">${d ? (dl < 0 ? "deadline passed" : `${dl} day${dl === 1 ? "" : "s"} left`) + ` · ${esc(fmtD(d))}` : "no longer listed"}</span>
          ${t.status ? `<span class="pill st st-${t.status}">${JSTATUS[t.status]}</span>` : ""}</div>
        <h3 class="job-t">${esc(t.snap?.title || id)}</h3><div class="job-m">${esc(t.snap?.institution || "")}</div>
        <div class="job-a">${t.snap?.url ? `<a class="btn" href="${esc(t.snap.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}<span class="grow"></span><div class="seg jst">${Object.entries(JSTATUS).map(([k, v]) => `<button data-js="${k}" class="${t.status === k ? "on" : ""}">${v}</button>`).join("")}</div></div>
        <textarea class="input job-note" data-jn rows="${t.note ? 3 : 1}" placeholder="Notes">${esc(t.note || "")}</textarea></article>`;
    }).join("") || `<div class="empty">${view === "applied" ? "Mark jobs as Applied and they are listed here, newest first." : "Save jobs you are interested in (your wishlist): they are listed here by deadline, with your notes."}</div>`);
  } else {
    el.innerHTML = head + `
      <div class="chips">${AREAS.map((k) => `<span class="chip ${area === k ? "on" : ""}" data-ja="${k}"><span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}</span>`).join("")}</div>
      <div class="toolbar"><input class="input" id="jQ" type="search" placeholder="Search title, institution, topic…" value="${esc(q.q || "")}" style="flex:1;min-width:12rem">
        <select class="input" id="jSrc"><option value="">All sources</option><option>INSPIRE</option><option value="AJO">AcademicJobsOnline</option></select>
        <select class="input" id="jReg"><option value="">All regions</option>${regions.map((r) => `<option ${r === reg ? "selected" : ""}>${esc(r)}</option>`).join("")}</select>
        <select class="input" id="jLet"><option value="">Letters: any</option><option value="ajo">Letters via AJO</option><option value="separate">Letters sent separately</option></select>
        <select class="input" id="jSort"><option value="deadline">Deadline first</option><option value="new">Newest</option><option value="match">Best match for you</option></select>
        <label class="small"><input type="checkbox" id="jPast" ${past ? "checked" : ""}> past deadlines</label></div>
      <p class="feedhead">${list.length} jobs</p>
      <div id="jList">${list.map(jobCard).join("") || `<div class="empty">No jobs match.</div>`}</div>`;
    $("#jSrc", el).value = src; $("#jSort", el).value = sort; $("#jLet", el).value = let_;
    $("#jLet", el).onchange = (e) => nav({ l: e.target.value });
    $$("[data-ja]", el).forEach((c) => (c.onclick = () => nav({ a: area === c.dataset.ja ? "" : c.dataset.ja })));
    $("#jSrc", el).onchange = (e) => nav({ s: e.target.value });
    $("#jReg", el).onchange = (e) => nav({ r: e.target.value });
    $("#jSort", el).onchange = (e) => nav({ o: e.target.value });
    $("#jPast", el).onchange = (e) => nav({ p: e.target.checked ? "1" : "" });
    let tq; $("#jQ", el).oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => nav({ q: e.target.value.trim() }), 400); };
    if (q.q) { const i = $("#jQ", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  $$("#jView [data-v]", el).forEach((b) => (b.onclick = () => nav({ v: b.dataset.v })));
  if ($("#ajAdd", el)) {
    const idOf = (u) => { const i = u.match(/inspirehep\.net\/(?:api\/)?jobs\/(\d+)/), a = u.match(/academicjobsonline\.org\/ajo\/jobs\/(\d+)/);
      return i ? "inspire:" + i[1] : a ? "ajo:" + a[1] : "link:" + u.replace(/^https?:\/\//, "").slice(0, 80); };
    $("#ajFetch", el).onclick = async () => {
      const u = $("#ajUrl", el).value.trim(), id = idOf(u), msg = $("#ajMsg", el);
      const known = all.find((x) => x.id === id);
      if (known) { $("#ajTitle", el).value = known.title; $("#ajInst", el).value = known.institution; $("#ajDl", el).value = known.deadline; msg.textContent = "This job is already in the list (it was filled in from there)."; return; }
      if (!id.startsWith("inspire:")) { msg.textContent = "Type the title, institution and deadline, then Add."; return; }
      msg.textContent = "Reading INSPIRE…";
      try {
        const m = (await (await fetch("https://inspirehep.net/api/jobs/" + id.slice(8))).json()).metadata;
        $("#ajTitle", el).value = m.position || ""; $("#ajInst", el).value = (m.institutions || []).map((x) => x.value).join("; "); $("#ajDl", el).value = m.deadline_date || "";
        msg.textContent = m.status === "open" ? "Filled in from INSPIRE." : `Filled in from INSPIRE. Note: INSPIRE shows this ad as ${m.status}${m.deadline_date ? " (deadline " + m.deadline_date + ")" : ""}; set the new deadline if it was extended.`;
      } catch { msg.textContent = "Could not read INSPIRE; type the details."; }
    };
    $("#ajAdd", el).onclick = () => {
      const u = $("#ajUrl", el).value.trim(), title = $("#ajTitle", el).value.trim(), msg = $("#ajMsg", el);
      if (!u && !title) { msg.textContent = "Paste a link or type a title."; return; }
      const id = u ? idOf(u) : "manual:" + Date.now(), st = $("#ajSt", el).value, today = new Date().toISOString().slice(0, 10);
      const rec = (JTRACK[id] = JTRACK[id] || {});
      rec.status = st; rec.updated = today; if (st === "applied" && !rec.applied_on) rec.applied_on = today;
      rec.snap = { title: title || u, institution: $("#ajInst", el).value.trim(), deadline: $("#ajDl", el).value, url: u };
      saveJobTrack(); renderJobs({ ...q, v: st === "saved" ? "saved" : "applied" }, el);
    };
  }
  $$(".job", el).forEach((card) => {
    const id = card.dataset.job, j = all.find((x) => x.id === id);
    const rec = () => (JTRACK[id] = JTRACK[id] || {});
    const snap = () => { if (j) rec().snap = { title: j.title, institution: j.institution, deadline: j.deadline, url: j.url }; };
    $$("[data-js]", card).forEach((b) => (b.onclick = () => {
      const t = rec(); t.status = t.status === b.dataset.js ? "" : b.dataset.js; t.updated = new Date().toISOString().slice(0, 10);
      if (t.status === "applied" && !t.applied_on) t.applied_on = t.updated;
      snap(); saveJobTrack(); renderJobs(q, el);
    }));
    const n = $("[data-jn]", card);
    if (n) { let tn; n.oninput = () => { clearTimeout(tn); tn = setTimeout(() => { rec().note = n.value; rec().updated = new Date().toISOString().slice(0, 10); snap(); saveJobTrack(); }, 600); };
      n.onfocus = () => (n.rows = Math.max(n.rows, 3)); }
  });
}

/* ---------------------------------------------------------------- CONFERENCES (owner only) */
let CONFS = null, CTRACK = null, CSHA = null, cSaveT = null;
const CSTATUS = { interested: "Interested", abstract: "Abstract sent", talk: "Talk accepted", registered: "Registered", attended: "Attended" };
async function loadConfTrack() {
  const r = await fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/conf_track.json`, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
  if (r.status === 404) { CTRACK = {}; CSHA = null; return; }
  const d = await r.json(); CSHA = d.sha;
  CTRACK = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(d.content.replace(/\n/g, "")), (c) => c.charCodeAt(0))));
}
function saveConfTrack() { // debounced write to the private repo
  clearTimeout(cSaveT);
  cSaveT = setTimeout(async () => {
    const put = () => fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/conf_track.json`, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
      body: JSON.stringify({ message: "Conferences: update plans", ...(CSHA ? { sha: CSHA } : {}), content: btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(CTRACK, null, 1)))) }) });
    let r = await put();
    if (r.status === 409 || r.status === 422) { const mine = CTRACK; await loadConfTrack(); CTRACK = { ...CTRACK, ...mine }; r = await put(); }
    if (r.ok) { CSHA = (await r.json()).content.sha; toast("Saved"); } else toast(r.status === 403 ? "This key cannot write to the private repo" : "Could not save (" + r.status + ")");
  }, 800);
}
const confMine = (c) => c.areas.some((a) => JMAIN.includes(a)) || (c.why || []).length;
function confDates(c) {
  const o = c.opening, e = c.closing || o; if (!o) return "dates not given";
  const a = new Date(o + "T12:00"), b = new Date(e + "T12:00"), M = (d) => d.toLocaleDateString("en-GB", { month: "short" });
  if (o === e) return fmtD(o);
  if (a.getFullYear() !== b.getFullYear()) return `${fmtD(o)} – ${fmtD(e)}`;
  return a.getMonth() === b.getMonth() ? `${a.getDate()}–${b.getDate()} ${M(a)} ${a.getFullYear()}` : `${a.getDate()} ${M(a)} – ${b.getDate()} ${M(b)} ${a.getFullYear()}`;
}
function confWhen(c) {
  const s = daysLeft(c.opening), e = daysLeft(c.closing || c.opening);
  if (s === null) return "";
  if (s <= 0 && e >= 0) return `<span class="dl soon">on now</span>`;
  if (e < 0) return `<span class="dl past">over</span>`;
  return `<span class="dl ${s <= 30 ? "soon" : ""}">${s === 1 ? "tomorrow" : s < 60 ? `in ${s} days` : `in ${Math.round(s / 30.4)} months`}</span>`;
}
/* deadlines read from the conference website: open first, "not stated" next, passed last (tagged) */
function confDl(c) {
  const D = c.deadlines || {}, today = todayLocal(), tags = [];
  const left = (d) => { const n = daysLeft(d); return n === 0 ? "today" : n === 1 ? "1 day left" : `${n} days left`; };
  if (D.abstract) tags.push(D.abstract >= today && D.abstract_state !== "closed" ? `<span class="cdl ${daysLeft(D.abstract) <= 14 ? "soon" : "ok"}">Abstracts due ${esc(fmtD(D.abstract))} · ${left(D.abstract)}</span>` : `<span class="cdl past">Abstract deadline passed${D.abstract < today ? ` (${esc(fmtD(D.abstract))})` : ""}</span>`);
  else if (D.abstract_state === "closed") tags.push(`<span class="cdl past">Abstract submission closed</span>`);
  else if (D.abstract_state === "open") tags.push(`<span class="cdl ok">Call for abstracts open</span>`);
  else if (D.abstract_state === "soon") tags.push(`<span class="cdl ok">Call for abstracts opens soon</span>`);
  if (D.registration) tags.push(D.registration >= today ? `<span class="cdl ${daysLeft(D.registration) <= 14 ? "soon" : "ok"}">Registration until ${esc(fmtD(D.registration))} · ${left(D.registration)}</span>` : `<span class="cdl past">Registration closed (${esc(fmtD(D.registration))})</span>`);
  else if (D.registration_state === "closed") tags.push(`<span class="cdl past">Registration closed</span>`);
  const extra = D.extra || [];
  extra.forEach((e) => tags.push(e.date >= today ? `<span class="cdl ${daysLeft(e.date) <= 14 ? "soon" : "ok"}">${esc(e.what[0].toUpperCase() + e.what.slice(1))} due ${esc(fmtD(e.date))} · ${left(e.date)}</span>`
    : `<span class="cdl past">${esc(e.what[0].toUpperCase() + e.what.slice(1))} was due ${esc(fmtD(e.date))}</span>`));
  const abOpen = (D.abstract && D.abstract >= today && D.abstract_state !== "closed") || D.abstract_state === "open" || D.abstract_state === "soon";
  const regOpen = D.registration && D.registration >= today && D.registration_state !== "closed";
  const known = D.abstract || D.registration || D.abstract_state || D.registration_state || extra.length;
  const state = abOpen || regOpen ? "open" : known ? "passed" : "unknown";
  if (!known) tags.push(`<span class="cdl unk">Deadline not stated · check the website</span>`);
  const next = [abOpen && D.abstract, regOpen && D.registration, ...extra.map((e) => e.date >= today && e.date)].filter(Boolean).sort()[0] || "";
  return { state, tags: tags.join(""), next, from: D.from || "" };
}
function confCard(c) {
  const t = CTRACK[c.id] || {}, hl = c.areas.some((a) => JMAIN.includes(a)) || (c.why || []).length;
  const main = c.areas.find((a) => JMAIN.includes(a)) || c.areas[0];
  const where = [c.city, c.country].filter(Boolean).join(", ");
  return `<article class="job conf ${hl ? "hl" : ""}" style="${hl ? `--jc:${ac(main)}` : ""}" data-conf="${esc(c.id)}">
    <div class="job-top"><span class="conf-d">${esc(confDates(c))}</span>${confWhen(c)}${c.core ? `<span class="pill">Core HEP</span>` : ""}
      ${t.status ? `<span class="pill st st-c-${t.status}">${CSTATUS[t.status]}</span>` : ""}</div>
    <h3 class="job-t">${esc(c.title)}${c.acronym && !c.title.includes(c.acronym) ? ` <span class="muted">(${esc(c.acronym)})</span>` : ""}</h3>
    <div class="job-m">${esc(where || "Location not given")}${c.series?.length ? ` · series: ${esc(c.series.join(", "))}` : ""}</div>
    <div class="conf-dl" title="${esc(confDl(c).from ? "Read from the " + confDl(c).from : "")}">${confDl(c).tags}</div>
    <div class="job-tags">${c.areas.map((a) => `<span class="area"><span class="dot" style="--c:${ac(a)}"></span>${esc(AREA_NAME[a] || a)}</span>`).join("")}${(c.tags || []).map((x) => `<span class="t">${esc(x)}</span>`).join("")}${(c.why || []).length ? `<span class="match" title="${esc(c.why.join("; "))}">for you</span>` : ""}</div>
    ${c.subtitle ? `<p class="job-s"><i>${esc(c.subtitle)}</i></p>` : ""}${c.summary ? `<p class="job-s">${esc(c.summary)}</p>` : ""}
    <div class="job-f muted small">${esc((c.categories || []).join(" · "))}${c.contact ? ` · contact: ${esc(c.contact)}` : ""}</div>
    <div class="job-a">
      ${c.url ? `<a class="btn accent" href="${esc(c.url)}" target="_blank" rel="noopener">Conference website ↗</a>` : ""}
      <a class="btn" href="${esc(c.inspire)}" target="_blank" rel="noopener">INSPIRE ↗</a>
      <span class="grow"></span>
      <div class="seg jst">${Object.entries(CSTATUS).map(([k, v]) => `<button data-cs="${k}" class="${t.status === k ? "on" : ""}">${v}</button>`).join("")}</div>
    </div>
    <textarea class="input job-note" data-cn placeholder="Notes (abstract deadline, fee, visa, travel grant…)" rows="${t.note ? 3 : 1}">${esc(t.note || "")}</textarea>
  </article>`;
}
async function renderConferences(q, el) {
  if (!CONFS || q.reload) {
    el.innerHTML = `<div class="loading">Loading conferences…</div>`;
    try { [CONFS] = await Promise.all([privGet("conferences.json"), loadConfTrack()]); } catch { el.innerHTML = `<div class="empty">The conference list is not ready yet. It is built with the next data update (every few hours).</div>`; return; }
  }
  const view = ["all", "mine", "plans"].includes(q.v) ? q.v : "mine";
  const area = AREAS.includes(q.a) ? q.a : "", ctry = q.c || "", mon = q.m || "", text = (q.q || "").toLowerCase(), sort = q.o || "date", hidePast = q.h === "1";
  const nav = (o) => go("conferences", { v: view, a: area, c: ctry, m: mon, q: q.q || "", o: sort === "date" ? "" : sort, h: hidePast ? "1" : "", ...o });
  const all = CONFS.conferences, open = all.filter((c) => (daysLeft(c.closing || c.opening) ?? 0) >= 0);
  const tracked = Object.entries(CTRACK).filter(([, t]) => t.status || t.note);
  const countries = [...new Set(open.map((c) => c.country).filter(Boolean))].sort();
  const months = [...new Set(open.map((c) => (c.opening || "").slice(0, 7)).filter(Boolean))].sort();
  const mName = (m) => new Date(m + "-15T12:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const head = `<header class="head"><div class="kicker">Owner only · INSPIRE-HEP conferences</div><h1 class="h-page">Conferences</h1>
      <p class="lede">Upcoming HEP meetings listed on INSPIRE: phenomenology, theory, experiment and lattice, plus cosmology and astroparticle meetings in your areas. Conferences in your areas (Flavor, EFT, Collider, Neutrino, DM) are highlighted. Updated with every data update · last ${esc(ago(CONFS.updated))}.</p></header>
    ${jobsWarn(CONFS).replace(/job list/g, "conference list").replace(/previous ads/g, "previous conferences")}<div class="toolbar"><div class="seg" id="cView">${[["mine", "In my areas", open.filter(confMine).length], ["all", "All upcoming", open.length], ["plans", "★ My conferences", tracked.length]]
      .map(([k, l, n]) => `<button data-v="${k}" class="${view === k ? "on" : ""}">${l}<span class="c">${n}</span></button>`).join("")}</div></div>`;
  if (view === "plans") {
    const rows = tracked.map(([id, t]) => [id, t, all.find((x) => x.id === id)]).sort((a, b) => ((a[2]?.opening || a[1].snap?.opening || "9999").localeCompare(b[2]?.opening || b[1].snap?.opening || "9999")));
    el.innerHTML = head + (rows.length ? `<p class="feedhead">${rows.length} conferences · by date</p>` : "") + (rows.map(([id, t, c]) => c ? confCard(c) :
      `<article class="job conf" data-conf="${esc(id)}"><div class="job-top"><span class="conf-d">${t.snap?.opening ? esc(fmtD(t.snap.opening)) : ""}</span><span class="dl past">no longer listed</span>${t.status ? `<span class="pill st st-c-${t.status}">${CSTATUS[t.status]}</span>` : ""}</div>
        <h3 class="job-t">${esc(t.snap?.title || id)}</h3><div class="job-m">${esc(t.snap?.where || "")}</div>
        <div class="job-a">${t.snap?.url ? `<a class="btn" href="${esc(t.snap.url)}" target="_blank" rel="noopener">Open ↗</a>` : ""}<span class="grow"></span><div class="seg jst">${Object.entries(CSTATUS).map(([k, v]) => `<button data-cs="${k}" class="${t.status === k ? "on" : ""}">${v}</button>`).join("")}</div></div>
        <textarea class="input job-note" data-cn rows="${t.note ? 3 : 1}" placeholder="Notes">${esc(t.note || "")}</textarea></article>`).join("")
      || `<div class="empty">Mark conferences as Interested, Abstract sent, Talk accepted, Registered or Attended: they are listed here by date, with your notes.</div>`);
  } else {
    const list = (view === "mine" ? open.filter(confMine) : open).filter((c) => (!area || c.areas.includes(area)) && (!ctry || c.country === ctry) && (!mon || (c.opening || "").startsWith(mon)) &&
      (!text || [c.title, c.subtitle, c.acronym, c.city, c.country, c.summary, (c.series || []).join(" "), (c.tags || []).join(" "), (c.keywords || []).join(" ")].join(" ").toLowerCase().includes(text)));
    // still open first, then "deadline not stated", then deadlines passed (tagged); within a group by the chosen order
    const G = { open: 0, unknown: 1, passed: 2 }, GN = ["Deadlines still open", "Deadline not stated on the website", "Deadlines passed"];
    const shown = hidePast ? list.filter((c) => confDl(c).state !== "passed") : list;
    const within = sort === "match" ? (a, b) => (b.match || 0) - (a.match || 0) || a.opening.localeCompare(b.opening) : sort === "new" ? (a, b) => (b.first_seen || "").localeCompare(a.first_seen || "") || a.opening.localeCompare(b.opening)
      : sort === "deadline" ? (a, b) => (confDl(a).next || "9999").localeCompare(confDl(b).next || "9999") || a.opening.localeCompare(b.opening) : (a, b) => (a.opening || "9999").localeCompare(b.opening || "9999");
    shown.sort((a, b) => G[confDl(a).state] - G[confDl(b).state] || within(a, b));
    let lastG = -1, lastM = "";
    const body = shown.map((c) => {
      const g = G[confDl(c).state], m = (c.opening || "").slice(0, 7);
      let h = "";
      if (g !== lastG) { h += `<h2 class="conf-group g${g}">${GN[g]} <span class="c">${shown.filter((x) => G[confDl(x).state] === g).length}</span></h2>`; lastM = ""; }
      if (sort === "date" && m !== lastM) h += `<h3 class="conf-month">${esc(mName(m))}</h3>`;
      lastG = g; lastM = m; return h + confCard(c);
    }).join("");
    const nPast = list.length - list.filter((c) => confDl(c).state !== "passed").length;
    el.innerHTML = head + `
      <div class="chips">${AREAS.map((k) => `<span class="chip ${area === k ? "on" : ""}" data-ca="${k}"><span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}</span>`).join("")}</div>
      <div class="toolbar"><input class="input" id="cQ" type="search" placeholder="Search title, place, series, topic…" value="${esc(q.q || "")}" style="flex:1;min-width:12rem">
        <select class="input" id="cCtry"><option value="">All countries</option>${countries.map((x) => `<option ${x === ctry ? "selected" : ""}>${esc(x)}</option>`).join("")}</select>
        <select class="input" id="cMon"><option value="">Any month</option>${months.map((x) => `<option value="${x}" ${x === mon ? "selected" : ""}>${esc(mName(x))}</option>`).join("")}</select>
        <select class="input" id="cSort"><option value="date">Conference date</option><option value="deadline">Next deadline first</option><option value="match">Best match for you</option><option value="new">Newly listed</option></select>
        <label class="small"><input type="checkbox" id="cHide" ${hidePast ? "checked" : ""}> hide passed deadlines${nPast ? ` (${nPast})` : ""}</label></div>
      <p class="feedhead">${shown.length} conferences · deadlines are read from each conference website, so check the website before relying on them</p>
      <div id="cList">${body || `<div class="empty">No conferences match.</div>`}</div>`;
    $("#cSort", el).value = sort;
    $$("[data-ca]", el).forEach((c) => (c.onclick = () => nav({ a: area === c.dataset.ca ? "" : c.dataset.ca })));
    $("#cCtry", el).onchange = (e) => nav({ c: e.target.value });
    $("#cMon", el).onchange = (e) => nav({ m: e.target.value });
    $("#cSort", el).onchange = (e) => nav({ o: e.target.value });
    $("#cHide", el).onchange = (e) => nav({ h: e.target.checked ? "1" : "" });
    let tq; $("#cQ", el).oninput = (e) => { clearTimeout(tq); tq = setTimeout(() => nav({ q: e.target.value.trim() }), 400); };
    if (q.q) { const i = $("#cQ", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }
  $$("#cView [data-v]", el).forEach((b) => (b.onclick = () => nav({ v: b.dataset.v })));
  $$(".conf", el).forEach((card) => {
    const id = card.dataset.conf, c = all.find((x) => x.id === id);
    const rec = () => (CTRACK[id] = CTRACK[id] || {});
    const snap = () => { if (c) rec().snap = { title: c.title, where: [c.city, c.country].filter(Boolean).join(", "), opening: c.opening, closing: c.closing, url: c.url || c.inspire }; };
    $$("[data-cs]", card).forEach((b) => (b.onclick = () => {
      const t = rec(); t.status = t.status === b.dataset.cs ? "" : b.dataset.cs; t.updated = new Date().toISOString().slice(0, 10);
      snap(); saveConfTrack(); renderConferences(q, el);
    }));
    const n = $("[data-cn]", card);
    if (n) { let tn; n.oninput = () => { clearTimeout(tn); tn = setTimeout(() => { rec().note = n.value; rec().updated = new Date().toISOString().slice(0, 10); snap(); saveConfTrack(); }, 600); };
      n.onfocus = () => (n.rows = Math.max(n.rows, 3)); }
  });
}

/* ---------------------------------------------------------------- ADMIN */
// editable lists of the owner profile (saved to private/me.json)
const ME_FIELDS = {
  talks: { title: "Talks & posters", cols: [["kind", "Type (Talk, Seminar, Poster…)", 8], ["title", "Title", 30], ["event", "Event / place", 22], ["when", "Date", 10], ["url", "Link (Indico, slides)", 14]], blank: { kind: "Talk", title: "", event: "", when: "", url: "" } },
  education: { title: "Education", cols: [["what", "Degree / role", 8], ["where", "Institution", 26], ["when", "Years", 10]], blank: { what: "", where: "", when: "" } },
  schools: { title: "Schools & workshops", cols: [["event", "School / workshop, place", 30], ["when", "Date", 12]], blank: { event: "", when: "" } },
  projects: { title: "Projects", cols: [["title", "Project", 26], ["with", "Supervisor, place", 18], ["when", "Date", 10]], blank: { title: "", with: "", when: "" } },
};
function editMeList(box, me, key) {
  const F = ME_FIELDS[key];
  let rows = (me[key] || []).map((x) => ({ ...x }));
  const dlg = document.createElement("div");
  dlg.className = "me-edit";
  const draw = () => {
    dlg.innerHTML = `<div class="me-edit-in"><div class="sec"><h2>Edit ${F.title}</h2><span class="n">newest first</span></div>
      ${rows.map((x, i) => `<div class="me-row">${F.cols.map(([k, l, w]) => `<input class="input" data-i="${i}" data-k="${k}" placeholder="${esc(l)}" value="${esc(x[k] || "")}" style="flex:${w}">`).join("")}
        <button class="link" data-up="${i}" title="Move up">↑</button><button class="link" data-rm="${i}" title="Remove">✕</button></div>`).join("")}
      <div class="toolbar"><button class="btn" id="meAdd">+ Add</button><span class="grow"></span><button class="btn" id="meCancel">Cancel</button><button class="btn accent" id="meSave">Save</button></div>
      <p class="muted small" id="meMsg"></p></div>`;
    const read = () => $$("[data-i]", dlg).forEach((inp) => (rows[+inp.dataset.i][inp.dataset.k] = inp.value.trim()));
    $("#meAdd", dlg).onclick = () => { read(); rows.unshift({ ...F.blank }); draw(); $("[data-i='0']", dlg)?.focus(); };
    $$("[data-rm]", dlg).forEach((b) => (b.onclick = () => { read(); rows.splice(+b.dataset.rm, 1); draw(); }));
    $$("[data-up]", dlg).forEach((b) => (b.onclick = () => { read(); const i = +b.dataset.up; if (i > 0) [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; draw(); }));
    $("#meCancel", dlg).onclick = () => dlg.remove();
    $("#meSave", dlg).onclick = async () => {
      read();
      const msg = $("#meMsg", dlg); msg.textContent = "Saving…";
      try {
        const url = `https://api.github.com/repos/${PRIV_REPO}/contents/private/me.json`;
        const cur = await fetch(url, { cache: "no-store", headers: ghHeaders(ADMIN.token) }).then((r) => r.json());
        const fresh = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(cur.content.replace(/\n/g, "")), (c) => c.charCodeAt(0))));
        fresh[key] = rows.filter((x) => Object.values(x).some((v) => v && v !== F.blank.kind));
        const r = await fetch(url, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
          body: JSON.stringify({ message: `Profile: update ${key}`, sha: cur.sha, content: btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(fresh, null, 1)))) }) });
        if (!r.ok) throw new Error(r.status === 403 ? "This key cannot write to the private repo (needs Contents: read and write)." : "Saving failed (" + r.status + ").");
        dlg.remove(); toast("Saved"); renderMe(box);
      } catch (e) { msg.textContent = e.message; }
    };
  };
  draw();
  box.appendChild(dlg);
}
async function renderMe(box) { // owner profile (private/me.json) + live publications and citations from INSPIRE
  let me;
  try { me = await privGet("me.json"); } catch { box.innerHTML = `<div class="empty">Add private/me.json to show your profile here.</div>`; return; }
  const initials = me.name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2);
  const link = (l) => `<a class="mechip" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`;
  box.innerHTML = `<section class="me">
      <div class="me-hero">
        <div class="me-avatar">${esc(initials)}</div>
        <div class="me-id"><div class="kicker">${esc(me.position)} · ${esc(me.since || "")}</div>
          <h1 class="me-name">${esc(me.name)}</h1>
          <div class="me-aff">${esc(me.affiliation)}${me.supervisor ? ` · with <a href="${esc(me.supervisor.inspire)}" target="_blank" rel="noopener">${esc(me.supervisor.name)}</a>` : ""}</div></div>
      </div>
      <p class="me-bio">${esc(me.bio)} ${esc(me.interest)}</p>
      <div class="me-topics">${(me.topics || []).map((t) => `<span class="chip">${esc(t)}</span>`).join("")}</div>
      <div class="me-links">${(me.links || []).map(link).join("")}${(me.emails || []).map((e) => `<a class="mechip" href="mailto:${esc(e)}">${esc(e)}</a>`).join("")}</div>
      <div class="me-stats" id="meStats">${["Papers", "Citations", "h-index", "Talks"].map((l) => `<div class="me-stat"><b>…</b><span>${l}</span></div>`).join("")}</div>
      <div class="me-cols">
        <div><div class="sec"><h2>Publications</h2><span class="n">live from INSPIRE</span></div><ol class="me-pubs" id="mePubs"><li class="muted">Loading…</li></ol></div>
        <div>
          <div class="sec"><h2>Talks & posters</h2><span class="grow"></span><button class="link" data-edit="talks">Edit</button></div>
          <ul class="me-list">${(me.talks || []).map((t) => `<li><span class="me-k">${esc(t.kind)}</span><b>${/^https:\/\//.test(t.url || "") ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.title)}</a>` : esc(t.title)}</b><span class="muted small">${esc(t.event)} · ${esc(t.when)}</span></li>`).join("")}</ul>
          <div class="sec"><h2>Education</h2><span class="grow"></span><button class="link" data-edit="education">Edit</button></div>
          <ul class="me-list">${(me.education || []).map((e) => `<li><b>${esc(e.what)}</b> · ${esc(e.where)}<span class="muted small">${esc(e.when)}</span></li>`).join("")}</ul>
          <div class="sec"><h2>Schools & workshops</h2><span class="grow"></span><button class="link" data-edit="schools">Edit</button></div>
          <ul class="me-list">${(me.schools || []).map((e) => `<li>${esc(e.event)}<span class="muted small">${esc(e.when)}</span></li>`).join("")}</ul>
          <div class="sec"><h2>Projects</h2><span class="grow"></span><button class="link" data-edit="projects">Edit</button></div>
          <ul class="me-list">${(me.projects || []).map((e) => `<li><b>${esc(e.title)}</b><span class="muted small">${esc(e.with)} · ${esc(e.when)}</span></li>`).join("")}</ul>
          <div class="sec"><h2>Group</h2></div>
          <p class="small">${esc((me.group || []).join(" · "))}</p>
          <p class="muted small">${esc(me.open_to || "")}</p>
        </div>
      </div></section>`;
  $$("[data-edit]", box).forEach((b) => (b.onclick = () => editMeList(box, me, b.dataset.edit)));
  // photo from the private repo (private/photo.jpg); the initials stay if there is none
  fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/photo.jpg`, { cache: "no-store", headers: { ...ghHeaders(ADMIN.token), Accept: "application/vnd.github.raw+json" } })
    .then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b) $(".me-avatar", box).innerHTML = `<img src="${URL.createObjectURL(b)}" alt="${esc(me.name)}">`; }).catch(() => {});
  try {
    const q = encodeURIComponent("a " + me.inspire_bai);
    const d = await fetch(`https://inspirehep.net/api/literature?q=${q}&sort=mostrecent&size=100&fields=titles,arxiv_eprints,publication_info,citation_count,authors.full_name,earliest_date`).then((r) => r.json());
    const ps = d.hits.hits.map((h) => h.metadata);
    const cites = ps.map((m) => m.citation_count || 0).sort((a, b) => b - a);
    const h = cites.filter((c, i) => c >= i + 1).length;
    $("#meStats", box).innerHTML = [[ps.length, "Papers"], [cites.reduce((a, b) => a + b, 0), "Citations"], [h, "h-index"], [(me.talks || []).length, "Talks"]]
      .map(([v, l]) => `<div class="me-stat"><b>${v}</b><span>${l}</span></div>`).join("");
    $("#mePubs", box).innerHTML = ps.map((m) => {
      const ax = (m.arxiv_eprints || [])[0]?.value, pi = (m.publication_info || [])[0] || {};
      const jr = pi.journal_title ? `${pi.journal_title} ${pi.journal_volume || ""} (${pi.year || ""})` : "Preprint";
      const au = (m.authors || []).map((a) => a.full_name.split(",").reverse().join(" ").trim()).join(", ");
      return `<li><a class="me-pt" href="${ax ? "https://arxiv.org/abs/" + ax : "#"}" target="_blank" rel="noopener">${esc(m.titles[0].title)}</a>
        <span class="muted small">${esc(au)}</span><span class="small">${esc(jr)}${ax ? ` · arXiv:${ax}` : ""} · <b>${m.citation_count || 0}</b> citations</span></li>`;
    }).join("");
    typeset($("#mePubs", box));
  } catch { $("#mePubs", box).innerHTML = `<li class="muted">INSPIRE could not be reached.</li>`; }
}
function csToRx(p) { // same as classify._cs: {...} marks a case-sensitive part
  let out = "", depth = 0;
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === "\\" && i + 1 < p.length) { out += p.slice(i, i + 2); i++; continue; }
    if (ch === "{" && depth === 0 && !/^\{\d/.test(p.slice(i))) { out += "(?-i:"; depth = 1; continue; }
    if (ch === "}" && depth === 1) { out += ")"; depth = 0; continue; }
    out += ch;
  }
  return out;
}
// how full the private repos are (GitHub reports repo size in KB, updated with some delay)
async function renderStorage(box) {
  const size = (repo) => fetch(`https://api.github.com/repos/${repo}`, { cache: "no-store", headers: ghHeaders(ADMIN.token) }).then((r) => (r.ok ? r.json() : null)).then((d) => (d ? d.size : null)).catch(() => null);
  const [lib, med] = await Promise.all([size(PRIV_REPO), size(MEDIA_REPO)]);
  const mb = (kb) => Math.max(1, Math.round(kb / 1024));
  const row = (name, repo, kb) => { const pct = Math.min(100, (kb / (1024 * 1024)) * 100);
    return `<div class="meter-row"><div><b>${name}</b> <span>${mb(kb)} MB of 1 GB</span>${pct >= 70 ? ' <span class="warn">getting full</span>' : ""}</div>
      <div class="meter" role="meter" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct.toFixed(0)}" aria-label="${name} storage"><i style="width:${Math.max(pct, 0.6).toFixed(1)}%"></i></div>
      <div class="muted small">${esc(repo)}</div></div>`; };
  box.innerHTML = (med != null ? row("Slides and photos", MEDIA_REPO, med) : "") + (lib != null ? row(med != null ? "Notes and older slides" : "Notes, slides and photos", PRIV_REPO, lib) : "<p>Could not reach GitHub.</p>")
    + (med == null ? `<p class="small">New slides are saved in <b>${esc(PRIV_REPO.split("/")[1])}</b>. To keep them in their own repo, open your key on <a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">GitHub → Fine-grained tokens</a>, choose <b>Edit</b>, and add <b>${esc(MEDIA_REPO.split("/")[1])}</b> under Repository access (Contents: Read and write). The key itself stays the same.</p>` : "");
}
async function renderAdmin(q, el) {
  const head = `<header class="head"><div class="kicker">Owner only</div><h1 class="h-page">Admin</h1></header>`;
  if (!ADMIN) {
    const syncTok = lsGet("ar-sync-token", "");
    el.innerHTML = head + `<p class="lede">For you, Cited you, Library, Jobs, Conferences, Notebook and your People watchlist are private. Log in with your GitHub key to open them.</p>
      <div class="panel" style="max-width:34rem">
        <label class="field">GitHub key (fine-grained token with access to your private repo)<input class="input" id="adKey" type="password" autocomplete="off" placeholder="github_pat_…"></label>
        <div class="toolbar" style="margin-top:.6rem"><button class="btn accent" id="adGo">Log in</button>${syncTok ? `<button class="btn" id="adSync">Use my Library sync key</button>` : ""}</div>
        <p class="muted small" id="adMsg">The key is checked with GitHub: it must belong to <b>${OWNER}</b> and be able to read the private repo. It is stored only in this browser.</p></div>`;
    const go = async (tok) => { $("#adMsg", el).textContent = "Checking with GitHub…"; try { await adminLogin(tok); toast("Welcome back"); history.replaceState(null, "", "#admin"); setTimeout(() => location.reload(), 400); } catch (e) { $("#adMsg", el).textContent = e.message; } };
    $("#adGo", el).onclick = () => go($("#adKey", el).value);
    $("#adKey", el).onkeydown = (e) => { if (e.key === "Enter") go(e.target.value); };
    if ($("#adSync", el)) $("#adSync", el).onclick = () => go(syncTok);
    return;
  }
  el.innerHTML = `<div id="adMe"><div class="loading">Loading your profile…</div></div>
    <p class="muted small" style="margin-top:1.4rem">Logged in as <b>${esc(ADMIN.login)}</b> on this device · <button class="link" id="adOut">Log out</button></p>
    <div class="sec"><h2>Colours</h2><span class="n">what every visitor sees</span></div>
    <div class="palettes" id="adPal">${PALETTES.map(([id, name, paper, acc]) => `<label class="pal"><input type="radio" name="adPal" value="${id}"><span class="sw" style="background:linear-gradient(135deg, ${paper} 0 50%, ${acc} 50% 100%)"></span>${esc(name)}</label>`).join("")}</div>
    <div class="toolbar" style="margin-top:.7rem"><button class="btn accent" id="adPalSave">Save for all visitors</button><span class="muted small" id="adPalMsg">Click a palette to try it here. Each one has a matching dark version.</span></div>
    <div class="sec"><h2>Updates</h2></div><div id="adRuns" class="muted small">Loading…</div>
    <div id="adJobSrc" class="small" style="margin-top:.6rem">Checking job sites…</div>
    <div id="adConfSrc" class="small" style="margin-top:.6rem">Checking the conference site…</div>
    <div class="toolbar"><a class="btn" href="https://github.com/SubhajitIITG/arxiv_radar/actions/workflows/update.yml" target="_blank" rel="noopener">Run an update on GitHub ↗</a>
      <span class="muted small">There you can also tick Reclassify (after editing your profile), Cite all or People.</span></div>
    <div class="sec"><h2>Data</h2></div><div id="adData" class="muted small"></div>
    <div class="sec"><h2>Notebook storage</h2><span class="n">private repos · GitHub asks to keep each under 1 GB</span></div><div id="adStore" class="muted small">Checking…</div>
    <div class="sec"><h2>Research profile</h2><span class="n">private · used for For you</span></div>
    <p class="muted small">One regular expression per line ({…} = case-sensitive part). New papers use it at the next update; tick “Reclassify” when running an update to re-score stored papers.</p>
    <div id="adProf">Loading…</div>`;
  $("#adOut", el).onclick = () => adminLogout();
  // colours: preview on click, save to the private repo; the next update publishes it to every visitor
  const palNow = document.documentElement.dataset.palette || "";
  $$("#adPal input", el).forEach((r) => { r.checked = r.value === palNow; r.onchange = () => { applyPalette(r.value); $("#adPalMsg", el).textContent = "Previewing on this device. Press Save to keep it for everyone."; }; });
  $("#adPalSave", el).onclick = async () => {
    const p = ($("#adPal input:checked", el) || {}).value || "", msg = $("#adPalMsg", el);
    msg.textContent = "Saving…";
    try {
      const cur = await privRead("look.json");
      await privWrite("look.json", { palette: p, saved: new Date().toISOString() }, cur.sha, "Colour palette: " + (p || "default"), cur.repo);
      lsSet("ar-palette-pending", { palette: p, at: Date.now() });
      msg.innerHTML = 'Saved. Visitors see it after the next update (within 2 hours). To publish now, press <b>Run an update on GitHub</b> below.';
      toast("Colour palette saved");
    } catch (e) { msg.textContent = "Could not save: " + e.message; }
  };
  renderMe($("#adMe", el));
  const n = (x) => x.toLocaleString();
  $("#adData", el).innerHTML = `Papers in your areas: ${n(Object.values(S.stats).reduce((t, v) => t + (v.total || 0), 0))} (${S.months[0]} – ${S.months.at(-1)}) · journal months: ${S.pubMonths.length} (${S.pubMonths[0] || "—"} – ${S.pubMonths.at(-1) || "—"}) · data updated ${esc(ago(S.index.updated))}`;
  renderStorage($("#adStore", el));
  privGet("jobs.json").then((J) => {
    const names = { INSPIRE: "INSPIRE jobs", AJO: "AcademicJobsOnline" };
    const hrs = (s) => { const t = Date.parse(String(s || "").replace(" UTC", "Z").replace(" ", "T")); return isNaN(t) ? 1e9 : (Date.now() - t) / 36e5; };
    const rows = ["INSPIRE", "AJO"].map((k) => {
      const s = J.sources?.[k];
      const last = s?.ok || J.updated;
      const bad = !s?.ok || hrs(last) > 12 || s?.error;
      return `<div>${bad ? "⚠" : "✓"} <b>${names[k]}</b>: last fetched ${esc(ago(last))}${s?.count != null ? ` (${s.count} ads)` : ""}${s?.error ? ` · <span style="color:#c2410c">last try failed: ${esc(s.error)}</span>` : ""}</div>`;
    });
    $("#adJobSrc", el).innerHTML = `<div class="muted">Job sites (fetched with every update):</div>` + rows.join("");
  }).catch(() => { $("#adJobSrc", el).textContent = "Job list not readable (check the key)."; });
  privGet("conferences.json").then((C) => {
    const s = C.sources?.INSPIRE, last = s?.ok || C.updated, t = Date.parse(String(last || "").replace(" UTC", "Z").replace(" ", "T"));
    const bad = !s?.ok || isNaN(t) || (Date.now() - t) / 36e5 > 12 || s?.error;
    $("#adConfSrc", el).innerHTML = `<div class="muted">Conference site (fetched with every update):</div><div>${bad ? "⚠" : "✓"} <b>INSPIRE conferences</b>: last fetched ${esc(ago(last))}${s?.count != null ? ` (${s.count} upcoming)` : ""}${s?.error ? ` · <span style="color:#c2410c">last try failed: ${esc(s.error)}</span>` : ""}</div>`;
  }).catch(() => { $("#adConfSrc", el).textContent = "Conference list not ready yet (it is built with the next update)."; });
  fetch("https://api.github.com/repos/SubhajitIITG/arxiv_radar/actions/workflows/update.yml/runs?per_page=6").then((r) => r.json()).then((d) => {
    $("#adRuns", el).innerHTML = (d.workflow_runs || []).map((r) => `<div>${r.conclusion === "success" ? "✓" : r.status !== "completed" ? "…" : "✗"} <a href="${r.html_url}" target="_blank" rel="noopener">${esc(r.created_at.replace("T", " ").slice(0, 16))} UTC</a> · ${esc(r.event)} · ${esc(r.conclusion || r.status)}</div>`).join("") || "No runs.";
  }).catch(() => { $("#adRuns", el).textContent = "Could not reach GitHub."; });
  let prof, sha;
  try {
    const r = await fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/profile.json`, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
    const d = await r.json(); sha = d.sha; prof = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(d.content.replace(/\n/g, "")), (c) => c.charCodeAt(0))));
  } catch { $("#adProf", el).textContent = "Could not load the profile."; return; }
  const lines = (a) => esc((a || []).join("\n"));
  const draw = () => {
    $("#adProf", el).innerHTML = `<div class="adgrid">${prof.clusters.map((c, i) => `<div class="panel"><div class="toolbar" style="margin:0 0 .4rem"><input class="input" data-cl="${i}" data-f="label" value="${esc(c.label)}" style="flex:1"><label class="field inline">weight<input class="input" data-cl="${i}" data-f="weight" type="number" step="0.5" value="${c.weight}" style="width:5rem"></label><button class="link" data-del="${i}">remove</button></div>
        <textarea class="input" data-cl="${i}" data-f="patterns" rows="${Math.min(8, c.patterns.length + 1)}" spellcheck="false">${lines(c.patterns)}</textarea></div>`).join("")}</div>
      <div class="toolbar"><button class="btn" id="adAdd">+ Add theme</button></div>
      <div class="adgrid">
        <label class="field">Match threshold (score needed for “For you”)<input class="input" id="adThr" type="number" step="0.5" value="${prof.match_threshold}"></label>
        <label class="field">People you follow (one name per line, as arXiv prints it)<textarea class="input" id="adWatch" rows="6">${lines(prof.watch_authors)}</textarea></label>
        <label class="field">Your INSPIRE ids (BAI), for Cited you<textarea class="input" id="adBai" rows="2">${lines(prof.inspire_authors)}</textarea></label>
        <label class="field">Extra papers to track (arXiv ids)<textarea class="input" id="adTrack" rows="4">${lines(prof.tracked_papers)}</textarea></label>
      </div>
      <div class="toolbar"><button class="btn accent" id="adSave">Save profile</button><span class="muted small" id="adSaveMsg"></span></div>`;
    $$("[data-del]", el).forEach((b) => (b.onclick = () => { prof = collect(); prof.clusters.splice(+b.dataset.del, 1); draw(); }));
    $("#adAdd", el).onclick = () => { prof = collect(); prof.clusters.push({ label: "New theme", weight: 1.5, patterns: [""] }); draw(); };
    $("#adSave", el).onclick = () => put(collect());
  };
  const collect = () => {
    const cl = prof.clusters.map((c, i) => ({ label: $(`[data-cl="${i}"][data-f="label"]`, el).value.trim(), weight: +$(`[data-cl="${i}"][data-f="weight"]`, el).value || 1,
      patterns: $(`[data-cl="${i}"][data-f="patterns"]`, el).value.split("\n").map((x) => x.trim()).filter(Boolean) }));
    const L = (id) => $(id, el).value.split("\n").map((x) => x.trim()).filter(Boolean);
    return { ...prof, clusters: cl, match_threshold: +$("#adThr", el).value || prof.match_threshold, watch_authors: L("#adWatch"), inspire_authors: L("#adBai"), tracked_papers: L("#adTrack") };
  };
  const put = async (p) => {
    const msg = $("#adSaveMsg", el);
    p = { ...p, clusters: p.clusters.filter((c) => c.label && c.patterns.length) };
    for (const c of p.clusters) for (const pat of c.patterns) { try { new RegExp(csToRx(pat).replace(/\(\?-i:/g, "(?:")); } catch { msg.textContent = `Not a valid pattern in “${c.label}”: ${pat}`; return; } }
    msg.textContent = "Saving…";
    const body = { message: "Edit research profile (Admin page)", sha, content: btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(p, null, 1)))) };
    const r = await fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/profile.json`, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) { msg.textContent = r.status === 403 ? "This key can read but not write the private repo (it needs Contents: read and write)." : `Saving failed (${r.status}).`; return; }
    sha = (await r.json()).content.sha; prof = p; draw(); toast("Profile saved");
  };
  draw();
}

/* ---------------------------------------------------------------- PUBLISHED */
async function renderPublished(q, el) {
  const J = ["PRL", "PRD", "JHEP", "EPJC", "PLB", "NPB"];
  const j = J.includes(q.j) ? q.j : "";
  const mine = q.mine === "1";
  if (!S.pubMonths.length) { el.innerHTML = `<header class="head"><h1 class="h-page">Published</h1></header><div class="empty">No journal data yet. It arrives with the next daily update.</div>`; return; }
  const lastM = S.pubMonths.at(-1);
  const pubIdx = S.index.published || [];
  const latestM = S.pubMonths.at(-1);
  const recent = await getPub(latestM);
  const latest = recent.reduce((m, x) => (x.date > m ? x.date : m), "") || new Date().toISOString().slice(0, 10);
  const rg = readRange(q, latest, q.win ? String(q.win) : "14");
  const since = rg.from, until = rg.to;
  const all = (await Promise.all(S.pubMonths.filter((m) => m >= since.slice(0, 7) && m <= until.slice(0, 7)).map(getPub))).flat();
  const inWin = all.filter((x) => x.date >= since && x.date <= until);
  const area = AREAS.includes(q.a) ? q.a : "";
  const inArea = (x) => !area || (x.topics || []).includes(area);
  const cnt = { "": 0 }; inWin.filter(inArea).forEach((x) => { cnt[""]++; cnt[x.pub] = (cnt[x.pub] || 0) + 1; });
  const inJ = inWin.filter((x) => (!j || x.pub === j) && (!mine || isMatch(x)));
  const acnt = { "": inJ.length }; inJ.forEach((x) => (x.topics || []).forEach((t) => (acnt[t] = (acnt[t] || 0) + 1)));
  const list = inJ.filter(inArea).sort((a, b) => b.date.localeCompare(a.date) || (b.match || 0) - (a.match || 0));
  const n = +q.n || PAGE;
  let lastDate = "", body = "";
  for (const p of list.slice(0, n)) {
    if (p.date !== lastDate) { body += `<div class="daygroup">${fmtDay(p.date)}</div>`; lastDate = p.date; }
    body += paperHTML(p);
  }
  const nav = (o) => go("published", { j, a: area, r: rg.r, from: rg.r === "custom" ? rg.from : "", to: rg.r === "custom" ? rg.to : "", mine: mine ? "1" : "", ...o });
  el.innerHTML = `<header class="head"><div class="kicker">Journals · ${esc(lastM)}</div><h1 class="h-page">Published</h1>
      <p class="lede">New papers in your areas from Phys. Rev. Lett., Phys. Rev. D, JHEP, Eur. Phys. J. C, Phys. Lett. B and Nucl. Phys. B, checked daily against what each journal published, plus arXiv papers that gained one of these journal references.</p></header>
    <div class="toolbar"><div class="seg" id="jSeg">${["", ...J].map((k) => `<button data-j="${k}" class="${j === k ? "on" : ""}">${k || "All"}<span class="c">${cnt[k] || 0}</span></button>`).join("")}</div>
      <span class="grow"></span>${ADMIN ? `<span class="chip ${mine ? "on" : ""}" id="pMine">For you only</span>` : ""}</div>
    <div class="tabs-area" id="pAreas"><button data-pa="" class="${area ? "" : "on"}">All areas<span class="c">${acnt[""] || 0}</span></button>${AREAS.map((k) => `<button data-pa="${k}" class="${area === k ? "on" : ""}"><span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}<span class="c">${acnt[k] || 0}</span></button>`).join("")}</div>
    ${rangeHTML(rg, "pRange")}
    <p class="feedhead">${fmtD(since)} – ${fmtD(until)}${S.pubMonths.length && since.slice(0, 7) < S.pubMonths[0] ? ` · journal tracking starts ${fmtMonth(S.pubMonths[0])}` : ""}</p>
    <div class="cardlist">${body || `<div class="empty">Nothing in this window.</div>`}</div>
    ${list.length > n ? `<div class="pager"><button class="btn" id="pMore">Show more · ${list.length - n} left</button></div>` : ""}`;
  typeset(el);
  $$("#jSeg button", el).forEach((b) => (b.onclick = () => nav({ j: b.dataset.j })));
  if ($("#pMine", el)) $("#pMine", el).onclick = () => nav({ mine: mine ? "" : "1" });
  $$("#pAreas [data-pa]", el).forEach((b) => (b.onclick = () => nav({ a: b.dataset.pa, n: "" })));
  wireRange(el, "pRange", rg, nav);
  if ($("#pMore", el)) $("#pMore", el).onclick = () => nav({ n: n + PAGE });
}

/* ---------------------------------------------------------------- LIBRARY */
const STATUS = { toread: "To read", reading: "Reading", done: "Done" };
function renderLibrary(q, el) {
  const st = ["all", "toread", "reading", "done"].includes(q.s) ? q.s : "all";
  const qq = (q.q || "").toLowerCase();
  const area = AREAS.includes(q.a) ? q.a : "", tag = q.t || "";
  // areas and tags from the current classification when the paper is loaded; older saves map dm/baryo to DM & Cosmo
  const cur = (x) => paper(x.p.key || x.p.id) || x.p;
  const areasOf = (x) => [...new Set((cur(x).topics || []).map((t) => (t === "dm" || t === "baryo" ? "cosmo" : t)))];
  const tagsOf = (x) => cur(x).tags || [];
  const items = Object.values(LIB).sort((a, b) => b.updated - a.updated);
  const cnt = { all: items.length }; items.forEach((x) => (cnt[x.status] = (cnt[x.status] || 0) + 1));
  const inSt = items.filter((x) => (st === "all" || x.status === st) &&
    (!qq || (x.p.title + " " + x.note + " " + x.p.authors.join(" ") + " " + tagsOf(x).join(" ")).toLowerCase().includes(qq)));
  const acnt = {}; inSt.forEach((x) => areasOf(x).forEach((a) => (acnt[a] = (acnt[a] || 0) + 1)));
  const inArea = inSt.filter((x) => !area || areasOf(x).includes(area));
  const tcnt = {}; inArea.forEach((x) => tagsOf(x).forEach((t) => (tcnt[t] = (tcnt[t] || 0) + 1)));
  const list = inArea.filter((x) => !tag || tagsOf(x).includes(tag));
  const libGo = (o) => go("library", { s: st, q: q.q || "", a: area, t: tag, ...o });
  el.innerHTML = `<header class="head"><div class="kicker">Reading list</div><h1 class="h-page">Library</h1>
      <p class="lede">Saved papers and your notes. They sync across your browsers and the app when Library sync is on (Settings).</p></header>
    <div class="toolbar"><div class="seg" id="libSeg">${["all", "toread", "reading", "done"].map((k) => `<button data-s="${k}" class="${st === k ? "on" : ""}">${k === "all" ? "All" : STATUS[k]}<span class="c">${cnt[k] || 0}</span></button>`).join("")}</div>
      <span class="grow"></span><input class="input" id="libQ" type="search" placeholder="Search notes and titles" value="${esc(q.q || "")}"></div>
    ${items.length ? `<div class="tabs-area" id="libAreas"><button data-la="" class="${area ? "" : "on"}">All areas<span class="c">${inSt.length}</span></button>${AREAS.map((k) => `<button data-la="${k}" class="${area === k ? "on" : ""}"><span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}<span class="c">${acnt[k] || 0}</span></button>`).join("")}</div>
    ${Object.keys(tcnt).length ? `<div class="subchips" id="libTags">${Object.entries(tcnt).sort((a, b) => b[1] - a[1]).slice(0, 16).map(([t, n]) => `<span class="chip ${tag === t ? "on" : ""}" data-lt="${esc(t)}">${esc(t)} <span class="c">${n}</span></span>`).join("")}</div>` : ""}` : ""}
    <div id="libList">${list.map((x) => paperHTML(paper(x.p.key || x.p.id) || x.p).replace('<div class="acts">', `<div class="acts"><div class="seg" style="margin-right:.4rem">${Object.entries(STATUS).map(([k, v]) => `<button data-act="status" data-v="${k}" class="${x.status === k ? "on" : ""}">${v}</button>`).join("")}</div>`)).join("")
      || `<div class="empty">${items.length ? "Nothing here." : "Save papers with the bookmark button. Notes you write are kept here too."}</div>`}</div>
    <div class="toolbar" style="margin-top:1.6rem"><button class="btn" id="libBib">Export BibTeX</button><button class="btn" id="libBackup">Backup</button><button class="btn" id="libRestore">Restore</button></div>`;
  typeset(el);
  $$("#libSeg button", el).forEach((b) => (b.onclick = () => libGo({ s: b.dataset.s })));
  $$("#libAreas [data-la]", el).forEach((b) => (b.onclick = () => libGo({ a: b.dataset.la, t: "" })));
  $$("#libTags [data-lt]", el).forEach((b) => (b.onclick = (e) => { e.stopPropagation(); libGo({ t: tag === b.dataset.lt ? "" : b.dataset.lt }); }));
  let t; $("#libQ", el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => { history.replaceState(null, "", `#library?s=${st}&a=${area}&t=${encodeURIComponent(tag)}&q=${encodeURIComponent(e.target.value)}`); renderLibraryList(el, st, e.target.value, area, tag); }, 250); };
  $("#libBib", el).onclick = () => download("library.bib", list.map((x) => localBib(x.p)).join("\n\n"));
  $("#libBackup", el).onclick = backup;
  $("#libRestore", el).onclick = () => $("#importFile").click();
}
function renderLibraryList(el, st, qv, a = "", t = "") { const q = { s: st, q: qv, a, t }; renderLibrary(q, el); const i = $("#libQ", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
function backup() { download(`flavor-radar-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ v: 1, lib: LIB, ai: AI }, null, 1), "application/json"); }
$("#importFile").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    let n = 0;
    for (const [id, x] of Object.entries(d.lib || {})) { if (!LIB[id] || x.updated > LIB[id].updated) { LIB[id] = x; n++; } }
    Object.assign(AI, d.ai || {}); for (const k of Object.keys(LIB)) LIB[k].updated = LIB[k].updated || Date.now(); saveLib(); saveAI(); toast(`Restored ${n} items`); route();
  } catch { toast("That file isn't a Flavor Radar backup"); }
  e.target.value = "";
};

/* ---------------------------------------------------------------- TRENDS */
function lineChart(months, series) {
  const W = 640, H = 200, L = 30, R = 10, T = 10, B = 24, max = Math.max(1, ...series.flatMap((s) => s.v));
  const x = (i) => L + (months.length < 2 ? (W - L - R) / 2 : (i * (W - L - R)) / (months.length - 1));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  let g = [0, 0.5, 1].map((f) => Math.round(f * max)).map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join("");
  g += months.map((m, i) => `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 && months.length > 1 ? "start" : i === months.length - 1 && months.length > 1 ? "end" : "middle"}">${fmtMon(m)}</text>`).join("");
  g += series.map((s) => `<polyline fill="none" stroke="${s.c}" stroke-width="1.8" points="${s.v.map((v, i) => x(i) + "," + y(v)).join(" ")}"/><circle cx="${x(s.v.length - 1)}" cy="${y(s.v.at(-1))}" r="3" fill="${s.c}"><title>${esc(s.n)}: ${s.v.at(-1)}</title></circle>`).join("");
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Papers per month by area">${g}</svg></div>
    <div class="legend">${series.map((s) => `<span><span class="dot" style="--c:${s.c}"></span>${esc(s.n)} ${s.v.at(-1)}</span>`).join("")}</div>`;
}
function bars(rows, prev, m) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return `<div class="bars">${rows.map((r) => {
    const d = prev ? r.n - (r.prev || 0) : null;
    return `<div class="bar" data-goto="${esc(r.goto)}" title="${esc(r.label)}${prev ? ` · ${r.prev || 0} expected from last month's pace` : ""}">
      <span class="nm"><span class="dot" style="--c:${r.c}"></span>${esc(r.short || THEME_SHORT(r.label))}</span><span class="tr"><span class="fl" style="width:${(100 * r.n) / max}%;--c:${r.c}"></span></span>
      <span class="n">${r.n}${d !== null && d !== 0 ? `<span class="d ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : "−"}${Math.abs(d)}</span>` : ""}</span></div>`;
  }).join("")}</div>`;
}
function longTermHTML() {
  const years = [...new Set(S.months.map((m) => m.slice(0, 4)))].sort();
  if (years.length < 4) return "";
  const cur = years.at(-1), monthsIn = S.months.filter((m) => m.startsWith(cur)).length;
  const yc = (y, k) => S.months.filter((m) => m.startsWith(y)).reduce((n, m) => n + (S.stats[m].categories[k] || 0), 0) * (y === cur ? 12 / Math.max(1, monthsIn) : 1);
  const W = 640, H = 210, L = 34, R = 10, T = 10, B = 24;
  const series = AREAS.map((k) => ({ k, v: years.map((y) => Math.round(yc(y, k))) }));
  const max = Math.max(1, ...series.flatMap((s) => s.v));
  const x = (i) => L + (i * (W - L - R)) / (years.length - 1), y = (v) => T + (1 - v / max) * (H - T - B);
  let g = [0, 0.5, 1].map((f) => Math.round(f * max)).map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--rule)"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end">${v}</text>`).join("");
  g += years.map((yr, i) => (i % 2 === 0 || i === years.length - 1 ? `<text x="${x(i)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === years.length - 1 ? "end" : "middle"}">${yr}</text>` : "")).join("");
  g += series.map((s) => `<polyline fill="none" stroke="${ac(s.k)}" stroke-width="1.8" points="${s.v.map((v, i) => x(i) + "," + y(v)).join(" ")}"/>`).join("");
  // sub-topics growing most: last 24 months vs the 24 before
  const win = (a, b) => { const c = {}; S.months.slice(a, b).forEach((m) => S.stats[m].subtopics.forEach((t) => (c[t.label] = (c[t.label] || 0) + t.n))); return c; };
  const n = S.months.length, now = win(n - 24, n), before = win(Math.max(0, n - 48), n - 24);
  const grow = Object.entries(now).filter(([, v]) => v >= 30).map(([k, v]) => ({ k, v, b: before[k] || 0, r: v / Math.max(10, before[k] || 0) })).sort((a, b) => b.r - a.r).slice(0, 8);
  return `<div class="sec"><h2>Long-term · since ${years[0]}</h2><span class="grow"></span><span class="n">papers per year${monthsIn < 12 ? `, ${cur} extrapolated` : ""}</span></div>
    <div class="chart"><svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Papers per year by area">${g}</svg></div>
    <div class="legend">${series.map((s) => `<span><span class="dot" style="--c:${ac(s.k)}"></span>${AREA_NAME[s.k]}</span>`).join("")}</div>
    ${grow.length ? `<div class="sec"><h2>Growing fastest</h2><span class="grow"></span><span class="n">last 2 years vs the 2 before</span></div>
      <div class="bars">${grow.map((g2) => `<div class="bar" data-goto="search?from=${S.months[Math.max(0, n - 24)]}&to=${S.months.at(-1)}&sub=${encodeURIComponent(g2.k)}&sort=cites"><span class="nm">${esc(S.shortOf[g2.k] || g2.k)}</span>
        <span class="tr"><span class="fl" style="width:${Math.min(100, 50 * g2.r)}%;--c:var(--good)"></span></span><span class="n">×${g2.r.toFixed(1)}</span></div>`).join("")}</div>` : ""}`;
}
function renderTrends(q, el) {
  const m = S.months.includes(q.m) ? q.m : S.months.at(-1);
  if (!m) { el.innerHTML = `<div class="empty">No data yet.</div>`; return; }
  const st = S.stats[m], i = S.months.indexOf(m), pm = S.months[i - 1], pv = pm ? S.stats[pm] : null;
  const days = (x) => Math.max(1, Object.keys(x.days).length), scale = pv ? days(st) / days(pv) : 1;
  const prevSub = Object.fromEntries((pv?.subtopics || []).map((s) => [s.label, Math.round(s.n * scale)]));
  const subs = st.subtopics.map((s) => ({ ...s, short: S.shortOf[s.label] || s.label, prev: prevSub[s.label] || 0, c: ac(s.cat), goto: `search?from=${m}&to=${m}&sub=${encodeURIComponent(s.label)}` }));
  const rising = subs.filter((s) => s.n >= 5).map((s) => ({ ...s, g: s.n / Math.max(2, s.prev) })).sort((a, b) => b.g - a.g)[0];
  const prof = (S.profile?.clusters || []).map((c) => ({ label: c, n: st.profile?.[c] || 0, prev: Math.round((pv?.profile?.[c] || 0) * scale), c: "var(--accent)", goto: `search?from=${m}&to=${m}&mine=1&sort=match` })).filter((r) => r.n).sort((a, b) => b.n - a.n);
  const win = S.months.slice(Math.max(0, i - 11), i + 1);
  const maxP = Math.max(1, ...st.trending.map((t) => t.n));
  el.innerHTML = `<header class="head"><div class="head-row"><div><div class="kicker">Monthly analysis</div><h1 class="h-page">Trends</h1></div>
      <select class="input" id="tMonth" aria-label="Month">${[...S.months].reverse().map((x) => `<option value="${x}" ${x === m ? "selected" : ""}>${fmtMonth(x)}</option>`).join("")}</select></div>
      <p class="callout">${fmtMonth(m)}${m === S.months.at(-1) ? " so far" : ""}: <b>${st.total}</b> relevant papers. Most active: <b>${esc(subs[0]?.short || "—")}</b> (${subs[0]?.n || 0})${rising ? `; rising fastest: <b>${esc(rising.short)}</b> (${rising.prev} → ${rising.n})` : ""}.${ADMIN ? ` <b>${st.n_match || 0}</b> matched your research.` : ""}</p></header>
    <div class="cols">
      <div><div class="sec"><h2>Hot topics</h2><span class="grow"></span><span class="n">vs ${pm ? fmtMon(pm) : "—"}, pace-adjusted</span></div>${bars(subs.slice(0, 14), pv, m)}</div>
      <div><div class="sec"><h2>Your themes</h2></div>${prof.length ? bars(prof, pv, m) : `<div class="empty">No matches this month.</div>`}</div>
    </div>
    ${longTermHTML()}
    <div class="sec"><h2>Areas over time</h2><span class="grow"></span><span class="n">last 12 months</span></div>
    ${lineChart(win, AREAS.map((k) => ({ n: AREA_NAME[k], c: ac(k), v: win.map((x) => S.stats[x].categories[k] || 0) })))}
    <div class="cols">
      <div><div class="sec"><h2>Phrases on the rise</h2></div><div class="phrases">${st.trending.slice(0, 20).map((t) => `<span data-goto="search?from=${m}&to=${m}&q=${encodeURIComponent(t.phrase)}" title="${t.n} papers · ×${t.lift} vs previous months" style="font-size:${(0.92 + 0.3 * Math.sqrt(t.n / maxP)).toFixed(2)}rem">${esc(t.phrase)}${t.lift >= 2 && i > 0 ? '<span class="lift">↑</span>' : ""}</span>`).join("")}</div></div>
      <div><div class="sec"><h2>Most cited</h2><span class="grow"></span><span class="n">INSPIRE</span></div><ol class="ranked">${st.top_cited.slice(0, 6).map((p) => `<li><a href="https://arxiv.org/abs/${p.id}" target="_blank" rel="noopener" style="color:var(--ink)">${esc(p.title)}</a><span class="c">${p.cites}</span></li>`).join("") || `<li class="muted">No citations yet</li>`}</ol></div>
    </div>`;
  typeset(el);
  $("#tMonth", el).onchange = (e) => go("trends", { m: e.target.value });
}

/* ---------------------------------------------------------------- SEARCH */
/* ---------------------------------------------------------------- SEARCH: papers outside the archive (via INSPIRE) */
// Flavor Radar stores only papers in your areas. Anything else on arXiv (any category, any year) is fetched live
// from INSPIRE, which mirrors every arXiv paper and, unlike arXiv's own API, can be read from a web page.
const ARXIV_ID_RX = /\b(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?\b/gi;
function inspireToPaper(m) {
  const ax = (m.arxiv_eprints || [])[0] || {}, pi = (m.publication_info || []).find((x) => x.journal_title) || {};
  const abs = (m.abstracts || []).find((x) => /arxiv/i.test(x.source || "")) || (m.abstracts || [])[0] || {};
  const name = (n) => (n.includes(",") ? n.split(",").slice(1).join(",").trim() + " " + n.split(",")[0].trim() : n);
  const jref = pi.journal_title ? `${pi.journal_title} ${pi.journal_volume || ""} (${pi.year || ""}) ${pi.artid || pi.page_start || ""}`.replace(/\s+/g, " ").trim() : "";
  const id = ax.value || `inspire:${m.control_number}`;
  return { id, arxiv: ax.value || "", title: m.titles?.[0]?.title || "(no title)", abstract: abs.value || "", authors: (m.authors || []).map((a) => name(a.full_name || "")), allAu: (m.authors || []).map((a) => a.full_name).join("; "),
    date: (m.preprint_date || m.earliest_date || "").slice(0, 10), primary: (ax.categories || [])[0] || "", cats: ax.categories || [], journal: jref, jref, doi: m.dois?.[0]?.value || "",
    comment: (m.comments || [])[0]?.value || "", topics: ["other"], tags: [], subtopics: [], cites: m.citation_count ?? null, inspire: m.control_number, remote: true };
}
async function inspireSearch(q, size = 25, sort = "mostrelevant") {
  const fields = "titles,abstracts,authors.full_name,arxiv_eprints,preprint_date,earliest_date,dois,publication_info,citation_count,control_number,comments";
  const r = await fetch(`https://inspirehep.net/api/literature?sort=${sort}&size=${size}&fields=${fields}&q=${encodeURIComponent(q)}`);
  if (!r.ok) throw new Error("INSPIRE " + r.status);
  return (await r.json()).hits.hits.map((h) => inspireToPaper(h.metadata));
}
function remoteSearchBox(el, f, foundIds) {
  const box = $("#sRemote", el); if (!box || !f.q) return;
  const ids = [...new Set([...f.q.matchAll(ARXIV_ID_RX)].map((x) => x[1]))];
  const missing = ids.filter((i) => !foundIds.has(i));
  const show = (ps, label) => {
    ps = ps.filter((p) => !foundIds.has(p.id));
    ps.forEach((p) => { if (!S.byId.has(p.id)) S.byId.set(p.id, p); });
    box.innerHTML = `<h2 class="remote-h">${label} <span class="muted small">${ps.length ? `${ps.length} paper${ps.length === 1 ? "" : "s"} · fetched live from INSPIRE (all of arXiv)` : ""}</span></h2>` +
      (ps.map((p) => paperHTML(p)).join("") || `<div class="empty">Nothing found on INSPIRE either. A paper announced today can take a few hours to appear there: <a href="https://arxiv.org/abs/${esc(missing[0] || "")}" target="_blank" rel="noopener">open it on arXiv ↗</a></div>`);
    typeset(box);
    if (ids.length && !foundIds.size) $("#sCount", el).textContent = ps.length ? "Not in Flavor Radar's archive (outside your areas): shown below from INSPIRE" : "Not found";
  };
  const run = async (q, label) => {
    box.innerHTML = `<div class="loading">Searching all of arXiv via INSPIRE…</div>`;
    try { show(await inspireSearch(q), label); } catch { box.innerHTML = `<div class="empty">Could not reach INSPIRE. Check your connection and try again.</div>`; }
  };
  if (ids.length) {
    if (missing.length && !foundIds.size) { const l = $("#sList", el); if (l) l.innerHTML = ""; const c = $("#sChart", el); if (c) c.innerHTML = ""; $("#sCount", el).textContent = "Not in Flavor Radar's archive (outside your areas): fetching it from INSPIRE…"; }
    if (missing.length) run(missing.map((i) => "arxiv:" + i).join(" or "), "Not in Flavor Radar's archive");
    else box.innerHTML = "";
    return;
  }
  box.innerHTML = `<div class="remote-ask"><span class="muted small">Flavor Radar keeps papers in your areas only.</span> <button class="btn" id="sRemoteGo">Search all of arXiv for “${esc(f.q)}”</button></div>`;
  $("#sRemoteGo", el).onclick = () => run(f.q, "From all of arXiv");
}

async function renderSearch(q, el) {
  const last = S.months.at(-1);
  const f = { from: S.months.includes(q.from) ? q.from : (q.q || q.tag || q.sub ? S.months[0] : S.months[Math.max(0, S.months.length - 13)]) || last, to: S.months.includes(q.to) ? q.to : last,
    areas: (q.areas || "").split(",").filter((a) => AREAS.includes(a)), tag: q.tag || "", sub: q.sub || "", q: q.q || "",
    mine: q.mine === "1", full: q.full === "1", sort: q.sort || "new", page: +q.page || 0 };
  const push = (o) => go("search", { ...f, areas: (o.areas ?? f.areas).join(","), mine: (o.mine ?? f.mine) ? "1" : "", full: (o.full ?? f.full) ? "1" : "", page: 0, ...Object.fromEntries(Object.entries(o).filter(([k]) => !["areas", "mine", "full"].includes(k))) });
  const opts = [...S.months].reverse().map((m) => `<option value="${m}">${fmtMonth(m)}</option>`).join("");
  const allTags = [...new Set(Object.values(S.shortOf))].sort((a, b) => a.localeCompare(b));
  el.innerHTML = `<header class="head"><div class="kicker">Archive</div><h1 class="h-page">Search</h1></header>
    <div class="toolbar"><input class="input" id="sQ" type="search" placeholder="Title, abstract, author or arXiv id, e.g. R(D*), Buras, 2611.12345" value="${esc(f.q)}" style="flex:1;min-width:14rem"></div>
    <div class="toolbar">
      <label class="field">From<select class="input" id="sFrom">${opts}</select></label>
      <label class="field">To<select class="input" id="sTo">${opts}</select></label>
      <label class="field">Tag<select class="input" id="sTag"><option value="">Any</option>${allTags.map((t) => `<option ${t === f.tag ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>
      <label class="field">Sort<select class="input" id="sSort"><option value="new">Newest</option><option value="old">Oldest</option><option value="cites">Most cited</option>${ADMIN ? `<option value="match">Best match for you</option>` : ""}</select></label>
    </div>
    <div class="chips">${AREAS.map((k) => `<span class="chip ${f.areas.includes(k) ? "on" : ""}" data-a="${k}"><span class="dot" style="--c:${ac(k)}"></span>${AREA_NAME[k]}</span>`).join("")}
      ${ADMIN ? `<span class="chip ${f.mine ? "on" : ""}" id="sMine">For you only</span>` : ""}<span class="chip ${f.full ? "on" : ""}" id="sFull" title="Also search papers outside your areas">Full arXiv</span>${f.sub ? `<span class="chip on" id="sSub">${esc(S.shortOf[f.sub] || f.sub)} ✕</span>` : ""}</div>
    <div class="toolbar" style="margin-top:0"><span class="muted small">Quick:</span>
      <button class="link" data-qr="1">this month</button><button class="link" data-qr="13">last year</button><button class="link" data-qr="60">last 5 years</button><button class="link" data-qr="0">all since ${esc(S.months[0].slice(0, 4))}</button></div>
    <div class="toolbar"><span class="muted small" id="sCount">Searching…</span><span class="grow"></span><button class="btn" id="sBib">BibTeX</button><button class="btn" id="sLink">Copy link</button></div>
    <div id="sChart"></div><div id="sList"></div><div class="pager" id="sPager"></div><div id="sRemote"></div>`;
  $("#sFrom", el).value = f.from; $("#sTo", el).value = f.to; $("#sSort", el).value = f.sort;
  $("#sFrom", el).onchange = (e) => push({ from: e.target.value });
  $("#sTo", el).onchange = (e) => push({ to: e.target.value });
  $("#sTag", el).onchange = (e) => push({ tag: e.target.value });
  $("#sSort", el).onchange = (e) => push({ sort: e.target.value });
  $$("[data-a]", el).forEach((c) => (c.onclick = () => { const s = new Set(f.areas); s.has(c.dataset.a) ? s.delete(c.dataset.a) : s.add(c.dataset.a); push({ areas: [...s] }); }));
  if ($("#sMine", el)) $("#sMine", el).onclick = () => push({ mine: !f.mine });
  $$("[data-qr]", el).forEach((b) => (b.onclick = () => { const n = +b.dataset.qr; push({ from: n ? S.months[Math.max(0, S.months.length - n)] : S.months[0], to: S.months.at(-1) }); }));
  $("#sFull", el).onclick = () => push({ full: !f.full });
  if ($("#sSub", el)) $("#sSub", el).onclick = () => push({ sub: "" });
  let t; $("#sQ", el).oninput = (e) => { clearTimeout(t); t = setTimeout(() => push({ q: e.target.value.trim() }), 450); };
  if (f.q) { const i = $("#sQ", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }

  // one normaliser for the query and the paper text (assets/search-core.js): R(D*), R(D^{(*)}) and $R_{D^*}$ match alike
  const SC = window.SearchCore, words = SC.words(f.q), rawWords = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const normCache = new WeakMap();
  const textOk = (p, t) => { let n = normCache.get(p); if (n == null) { n = SC.norm(t); normCache.set(p, n); } return n; };
  const paperHit = (p, t, names) => { if (!rawWords.length) return true; const n = textOk(p, t);
    return words.every((w) => n.includes(w)) || rawWords.every((w) => n.includes(SC.norm(w)) || nameHit(names, w)); };
  const nameRx = {};
  const nameHit = (names, w) => (nameRx[w] = nameRx[w] || new RegExp(`(^|[\\s,.;'-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[\\s,.;'-])`, "i")).test(names || "");
  const [lo, hi] = f.from <= f.to ? [f.from, f.to] : [f.to, f.from];
  const longRange = monthsBetween(lo, hi).length > 24; // up to two years: full monthly files, abstracts included
  if (longRange) {
    $("#sCount", el).textContent = "Searching the archive…";
    const years = [...new Set(monthsBetween(lo, hi).map((m) => m.slice(0, 4)))];
    const rows = [...(await Promise.all(years.map(getYear))).flat(), ...(f.full ? (await Promise.all(years.map(getOtherYear))).flat() : [])]
      .filter((p) => p.date.slice(0, 7) >= lo && p.date.slice(0, 7) <= hi);
    const res = rows.filter((p) => (!f.areas.length || p.topics.some((x) => f.areas.includes(x))) && (!f.tag || (p.tags || []).includes(f.tag)) &&
      (!f.sub || p.subtopics.includes(f.sub)) && (!f.mine || isMatch(p)) &&
      paperHit(p, p.title + " " + p.id + " " + (p.tags || []).join(" "), p.allAu || p.au));
    const sorters = { new: (a, b) => b.date.localeCompare(a.date), old: (a, b) => a.date.localeCompare(b.date), cites: (a, b) => (b.cites || 0) - (a.cites || 0), match: (a, b) => (b.match || 0) - (a.match || 0) };
    res.sort(sorters[f.sort] || sorters.new);
    $("#sCount", el).textContent = `${res.length.toLocaleString()} papers · ${fmtMonth(lo)} – ${fmtMonth(hi)} · ranges over two years search titles, authors and tags (two years or less also search abstracts)`;
    const byYear = years.map((y) => [y, res.filter((p) => p.date.startsWith(y)).length]);
    const mx = Math.max(1, ...byYear.map((x) => x[1]));
    $("#sChart", el).innerHTML = years.length > 1 ? `<div class="bars" style="margin:.2rem 0 .6rem">${byYear.map(([y, n]) => `<div class="bar" style="cursor:default"><span class="nm">${y}</span><span class="tr"><span class="fl" style="width:${(100 * n) / mx}%;--c:var(--accent)"></span></span><span class="n">${n}</span></div>`).join("")}</div>` : "";
    const per = 50, pages = Math.ceil(res.length / per), pg = Math.min(f.page, Math.max(0, pages - 1));
    $("#sList", el).innerHTML = res.slice(pg * per, (pg + 1) * per).map(briefHTML).join("") || `<div class="empty">No papers match.</div>`;
    typeset($("#sList", el));
    $("#sPager", el).innerHTML = pages > 1 ? Array.from({ length: Math.min(pages, 40) }, (_, k) => `<button class="btn ${k === pg ? "primary" : ""}" data-pg="${k}">${k + 1}</button>`).join("") : "";
    $$("[data-pg]", el).forEach((x) => (x.onclick = () => go("search", { ...f, areas: f.areas.join(","), mine: f.mine ? "1" : "", full: f.full ? "1" : "", page: x.dataset.pg })));
    $("#sBib", el).onclick = () => download(`search-${lo}_${hi}.bib`, res.slice(0, 2000).map(localBib).join("\n\n"));
    $("#sLink", el).onclick = () => copy(location.href, "Link copied");
    remoteSearchBox(el, f, new Set(res.map((p) => p.id)));
    return;
  }
  const all = [...await getRange(f.from, f.to), ...(f.full ? (await Promise.all(monthsBetween(f.from, f.to).map(getOther))).flat() : [])];
  const res = all.filter((p) => (!f.areas.length || p.topics.some((x) => f.areas.includes(x))) && (!f.tag || (p.tags || []).includes(f.tag)) &&
    (!f.sub || p.subtopics.includes(f.sub)) && (!f.mine || isMatch(p)) &&
    paperHit(p, p.title + " " + p.abstract + " " + p.id + " " + (p.tags || []).join(" "), p.authors.join("; ")));
  const sorters = { new: (a, b) => b.date.localeCompare(a.date), old: (a, b) => a.date.localeCompare(b.date), cites: (a, b) => (b.cites || 0) - (a.cites || 0), match: (a, b) => (b.match || 0) - (a.match || 0) };
  res.sort(sorters[f.sort] || sorters.new);
  const [a, b] = f.from <= f.to ? [f.from, f.to] : [f.to, f.from];
  $("#sCount", el).textContent = `${res.length} papers · ${fmtMonth(a)} – ${fmtMonth(b)}`;
  const ms = monthsBetween(a, b);
  $("#sChart", el).innerHTML = ms.length > 1 ? `<div class="bars" style="margin:.2rem 0 .6rem">${ms.map((m) => { const n = res.filter((p) => p.date.startsWith(m)).length, mx = Math.max(1, ...ms.map((x) => res.filter((p) => p.date.startsWith(x)).length));
    return `<div class="bar" style="cursor:default"><span class="nm">${fmtMonth(m)}</span><span class="tr"><span class="fl" style="width:${(100 * n) / mx}%;--c:var(--accent)"></span></span><span class="n">${n}</span></div>`; }).join("")}</div>` : "";
  const pages = Math.ceil(res.length / PAGE), pg = Math.min(f.page, Math.max(0, pages - 1));
  $("#sList", el).innerHTML = res.slice(pg * PAGE, (pg + 1) * PAGE).map((p) => paperHTML(p)).join("") || `<div class="empty">No papers match.</div>`;
  typeset($("#sList", el));
  $("#sPager", el).innerHTML = pages > 1 ? Array.from({ length: pages }, (_, k) => `<button class="btn ${k === pg ? "primary" : ""}" data-pg="${k}">${k + 1}</button>`).join("") : "";
  $$("[data-pg]", el).forEach((x) => (x.onclick = () => go("search", { ...f, areas: f.areas.join(","), mine: f.mine ? "1" : "", full: f.full ? "1" : "", page: x.dataset.pg })));
  $("#sBib", el).onclick = () => download(`search-${a}_${b}.bib`, res.map(localBib).join("\n\n"));
  $("#sLink", el).onclick = () => copy(location.href, "Link copied");
  remoteSearchBox(el, f, new Set(res.map((p) => p.id)));
}

/* ---------------------------------------------------------------- SYNC */
const WORKFLOW_URL = "https://github.com/SubhajitIITG/arxiv_radar/actions/workflows/update.yml";
let lastCheck = Date.now();
async function syncNow(quiet = false) {
  lastCheck = Date.now();
  if (!quiet) toast("Checking for new data…");
  const before = S.index.updated;
  try {
    const [idx, st] = await Promise.all([fetch("data/index.json", { cache: "reload" }).then((r) => r.json()), fetch("data/stats.json", { cache: "reload" }).then((r) => r.json())]);
    if (idx.updated !== before) {
      for (const k of Object.keys(S.cache)) if (!k.startsWith("idx:") || k.endsWith(String(new Date().getUTCFullYear()))) delete S.cache[k];
      S.index = idx; Object.assign(S.stats, st);
      S.months = [...new Set([...S.months, ...idx.months.map((m) => m.month)])].sort();
      S.days = S.months.flatMap((m) => Object.keys(S.stats[m]?.days || {})).sort();
      S.listDays = listDays();
      S.mainPub = new Set((idx.published || []).map((x) => x.month));
      S.pubMonths = [...new Set([...S.mainPub, ...(S.archPub || [])])].sort();
      toast("New papers loaded");
      const y = window.scrollY; route(); if (quiet) setTimeout(() => window.scrollTo(0, y), 300);
      return;
    }
  } catch { /* offline */ }
  if (quiet) return;
  sheet("Sync", `You already have the newest data (updated ${ago(before)}).

The site updates itself every 2 hours, at 17 minutes past (GitHub sometimes delays or skips a run).
arXiv announces new papers Sunday–Thursday around 20:00 US Eastern time.

Owner: to fetch arXiv right now, open
${WORKFLOW_URL}
and press “Run workflow” (needs your GitHub login). New papers appear here after 3–5 minutes; press Sync again then.`);
}

// automatic sync: when the app/tab comes back to the foreground (at most every 15 min) and hourly while open
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && S.index && Date.now() - lastCheck > 15 * 60e3) syncNow(true); });
window.addEventListener("online", () => { if (S.index) syncNow(true); });
setInterval(() => { if (S.index && document.visibilityState === "visible" && !$("#chat:not([hidden])")) syncNow(true); }, 60 * 60e3);

/* ---------------------------------------------------------------- LIBRARY SYNC (private GitHub repo) */
const b64enc = (str) => btoa(unescape(encodeURIComponent(str)));
const b64dec = (b) => decodeURIComponent(escape(atob(b.replace(/\s/g, ""))));
let syncTimer = null, syncing = false;
function scheduleSync() { if (lsGet("ar-sync-repo", "")) { clearTimeout(syncTimer); syncTimer = setTimeout(() => syncLibrary(false), 4000); } }
function mergeLib(remote) {
  const lib = {}, del = { ...(remote.deleted || {}) };
  for (const [k, t] of Object.entries(LIB_DEL)) del[k] = Math.max(del[k] || 0, t);
  for (const src of [remote.lib || {}, LIB]) for (const [k, x] of Object.entries(src)) if (!lib[k] || (x.updated || 0) > (lib[k].updated || 0)) lib[k] = x;
  for (const [k, t] of Object.entries(del)) if (lib[k] && (lib[k].updated || 0) <= t) delete lib[k];
  return { lib, del };
}
async function syncLibrary(verbose, attempt = 0) {
  const repo = lsGet("ar-sync-repo", ""), tok = lsGet("ar-sync-token", "");
  if (!repo || !tok) return "Not set up.";
  if (syncing) return "Sync already running…";
  syncing = true;
  const url = `https://api.github.com/repos/${repo}/contents/library.json`;
  const H = { Authorization: `Bearer ${tok}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" };
  try {
    let remote = {}, sha;
    const g = await fetch(url, { headers: H, cache: "no-store" });
    if (g.status === 401) throw new Error("GitHub rejected the token. Check it in Settings.");
    if (g.status === 404) { const rr = await fetch(`https://api.github.com/repos/${repo}`, { headers: H }); if (!rr.ok) throw new Error(`Repository ${repo} not found, or the token has no access to it.`); }
    else if (!g.ok) throw new Error(`GitHub error ${g.status}`);
    else {
      const j = await g.json(); sha = j.sha;
      const text = j.content ? b64dec(j.content) : await (await fetch(url, { headers: { ...H, Accept: "application/vnd.github.raw+json" }, cache: "no-store" })).text();
      remote = JSON.parse(text || "{}");
    }
    const { lib, del } = mergeLib(remote);
    const changedLocal = JSON.stringify(lib) !== JSON.stringify(LIB);
    LIB = lib; LIB_DEL = del; lsSet("ar-lib", LIB); lsSet("ar-lib-del", LIB_DEL); updateLibCount();
    const out = JSON.stringify({ v: 1, updated: Date.now(), lib, deleted: del });
    if (out.slice(out.indexOf(',"lib"')) !== JSON.stringify(remote).slice(JSON.stringify(remote).indexOf(',"lib"')) || !sha) {
      const p = await fetch(url, { method: "PUT", headers: { ...H, "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Library sync", content: b64enc(out), ...(sha ? { sha } : {}) }) });
      if (p.status === 409 || p.status === 422) { // changed meanwhile: merge again (a few times)
        syncing = false;
        if (attempt < 3) { await sleep(1500); return syncLibrary(verbose, attempt + 1); }
        throw new Error("GitHub kept reporting a conflict. Try Sync now again in a minute.");
      }
      if (p && !p.ok) throw new Error(p.status === 403 ? "The token cannot write to this repository (needs Contents: Read and write)." : `GitHub error ${p.status} while saving`);
    }
    lsSet("ar-sync-last", new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC");
    if (changedLocal && location.hash.startsWith("#library")) route();
    return `Synced · ${Object.keys(lib).length} paper${Object.keys(lib).length === 1 ? "" : "s"} in your Library`;
  } catch (e) {
    if (verbose) toast(e.message);
    return e.message || String(e);
  } finally { syncing = false; }
}
if (lsGet("ar-sync-repo", "")) setTimeout(() => syncLibrary(false), 2500);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") scheduleSync(); });

/* ---------------------------------------------------------------- SETTINGS */
let installEvt = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installEvt = e; if (location.hash.startsWith("#settings")) route(); });
function renderSettings(q, el) {
  const prov = provider();
  const keyName = prov === "gemini" ? "ar-gkey" : "ar-key";
  const key = lsGet(keyName, "");
  const theme = lsGet("ar-theme", "system");
  el.innerHTML = `<header class="head"><div class="kicker">Preferences</div><h1 class="h-page">Settings</h1></header>
    <div class="set"><h3>AI assistant</h3>
      <p>Choose which AI powers Summarise, Brief me, Trends insights and the Ask Radar chat. Keys are stored only in this browser and sent only to that provider.</p>
      <div class="row"><div class="seg" id="provSeg"><button data-p="gemini" class="${prov === "gemini" ? "on" : ""}">Gemini (free)</button><button data-p="local" class="${prov === "local" ? "on" : ""}">Local model</button><button data-p="claude" class="${prov === "claude" ? "on" : ""}">Claude</button></div></div>
      ${prov === "local" ? `<p><b>Local model</b> (no key, nothing leaves your computer): run <a href="https://ollama.com" target="_blank" rel="noopener">Ollama</a> or <a href="https://lmstudio.ai" target="_blank" rel="noopener">LM Studio</a> on this computer, then pick a model below.
          For Ollama, allow this website once by starting it with <code>OLLAMA_ORIGINS=https://subhajitiitg.github.io ollama serve</code> (address <code>http://localhost:11434/v1</code>). For LM Studio, start its server with CORS enabled (address <code>http://localhost:1234/v1</code>).
          Works on the computer that runs the model; the chat answers from your paper database (no web search).</p>
        <div class="row"><input class="input" id="lbaseIn" value="${esc(localBase())}" placeholder="http://localhost:11434/v1"><button class="btn" id="lFind">Find models</button></div>
        <div class="row"><select class="input" id="lModel">${lsGet("ar-lmodel", "") ? `<option>${esc(lsGet("ar-lmodel", ""))}</option>` : `<option value="">— press Find models —</option>`}</select><button class="btn primary" id="lSave">Use this model</button><button class="btn" id="lTest">Test</button></div>
        <span class="muted small" id="keyMsg">${lsGet("ar-lmodel", "") ? "Using " + esc(lsGet("ar-lmodel", "")) : "No model chosen yet."}</span>`
      : prov === "gemini" ? `<p><b>Gemini:</b> free key from <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> (starts with <code>AIza</code>). Free tier: no cost, rate-limited; Google may use free-tier prompts to improve its models (only public arXiv data is sent). ${lsGet("ar-gmodel", "") ? ` Model now: <code>${esc(lsGet("ar-gmodel", ""))}</code>.` : ""}</p>
        <div class="row"><span class="muted small">Model</span><div class="seg" id="gprefSeg"><button data-g="flash" class="${lsGet("ar-gpref", "flash") !== "pro" ? "on" : ""}">Flash · fast, higher free limits</button><button data-g="pro" class="${lsGet("ar-gpref", "flash") === "pro" ? "on" : ""}">Pro · stronger, lower free limits</button></div></div>`
        : `<p><b>Claude</b> (${MODEL}) with your Anthropic API key from <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a>: about $0.02 per summary, $0.05–0.10 per briefing, $0.10–0.30 per full-paper read.</p>`}
      ${prov === "local" ? "" : `<div class="row"><input class="input" id="keyIn" type="password" autocomplete="off" placeholder="${prov === "gemini" ? "AIza…" : "sk-ant-…"}" value="${esc(key)}"><button class="btn primary" id="keySave">Save</button>${key ? `<button class="btn" id="keyTest">Test</button><button class="btn" id="keyClear">Remove</button>` : ""}</div>
      <span class="muted small" id="keyMsg">${key ? `${prov === "gemini" ? "Gemini" : "Claude"} key saved on this device.` : "No key yet."}</span>`}
      <p class="muted small">Without any key, every paper still has an <b>Ask Claude</b> button that opens claude.ai with the paper filled in (any Claude account, free or paid).</p></div>
    <div class="set"><h3>Automatic insights</h3><p>When a key is saved, the AI analyses each month on the Trends page the first time you open it (about $0.05–0.15 per month, saved afterwards). Ask Radar (the button at the bottom right) answers questions using your papers and the web.</p>
      <div class="row"><div class="seg" id="autoSeg"><button data-v="1" class="${lsGet("ar-auto", true) ? "on" : ""}">On</button><button data-v="0" class="${lsGet("ar-auto", true) ? "" : "on"}">Off</button></div></div></div>
    <div class="set"><h3>Appearance</h3><div class="row"><div class="seg" id="themeSeg">${["system", "light", "dark", "night"].map((t) => `<button data-t="${t}" class="${theme === t ? "on" : ""}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div></div>
      <p class="muted small">Night: near-black with green, bold type and big cards. It stays dark whatever your device uses.</p></div>
    <div class="set"><h3>Install as an app</h3>
      <p>On Android or desktop Chrome: ${installEvt ? "use the button below." : "open the browser menu and choose “Install app” or “Add to Home screen”."} On iPhone: Safari → Share → “Add to Home Screen”. The app works offline with the papers you've already opened.</p>
      ${installEvt ? `<div class="row"><button class="btn accent" id="installBtn">Install Flavor Radar</button></div>` : ""}</div>
    <div class="set"><h3>Updates</h3><p>New papers are fetched automatically every 2 hours (GitHub sometimes delays a run). Data last updated ${esc(S.index.updated)} (${esc(ago(S.index.updated))}).</p>
      <div class="row"><button class="btn" id="syncSet">↻ Sync now</button></div></div>
    <div class="set" data-admin><h3>Sync your Library</h3>
      <p>Keep saved papers, notes and reading status the same on all your browsers and the Android app, through a <b>private</b> GitHub repository only you can see. One-time setup: create an empty private repository (e.g. <code>arxiv_radar_library</code>), then a <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">fine-grained token</a> with access to <i>only that repository</i> and permission <b>Contents: Read and write</b>. Enter both below on each device.</p>
      <div class="row"><input class="input" id="syRepo" placeholder="SubhajitIITG/arxiv_radar_library" value="${esc(lsGet("ar-sync-repo", ""))}"></div>
      <div class="row"><input class="input" id="syTok" type="password" autocomplete="off" placeholder="github_pat_…" value="${esc(lsGet("ar-sync-token", ""))}"><button class="btn primary" id="sySave">Save & sync</button>${lsGet("ar-sync-repo", "") ? `<button class="btn" id="syNow">Sync now</button><button class="btn" id="syOff">Turn off</button>` : ""}</div>
      <span class="muted small" id="syMsg">${lsGet("ar-sync-repo", "") ? `Syncing with ${esc(lsGet("ar-sync-repo", ""))}${lsGet("ar-sync-last", "") ? " · last synced " + esc(ago(lsGet("ar-sync-last", ""))) : ""}` : "Not set up."}</span></div>
    <div class="set"><h3>Your data</h3><p>${Object.keys(LIB).length} saved papers, ${Object.keys(LIB).filter((k) => LIB[k].note).length} with notes, ${Object.keys(AI).length} AI summaries. Back them up to move to another device.</p>
      <div class="row"><button class="btn" id="bk">Backup</button><button class="btn" id="rs">Restore</button></div></div>
    <div class="set"><h3>About</h3><p>What Flavor Radar does, where the data comes from, and who maintains it.</p>
      <div class="row"><a class="btn" href="#about">About this site</a></div>
      <p class="muted small">Maintained by <a href="#about">Subhajit Kala</a> · IIT Guwahati</p></div>`;
  $$("#gprefSeg [data-g]", el).forEach((b) => (b.onclick = () => { lsSet("ar-gpref", b.dataset.g); lsSet("ar-gmodel", ""); toast(b.dataset.g === "pro" ? "Using Gemini Pro" : "Using Gemini Flash"); route(); }));
  $$("#provSeg [data-p]", el).forEach((b) => (b.onclick = () => { lsSet("ar-provider", b.dataset.p); route(); }));
  if (prov === "local") {
    $("#lFind", el).onclick = async () => {
      lsSet("ar-lbase", $("#lbaseIn", el).value.trim());
      $("#keyMsg", el).textContent = "Looking for models…";
      try {
        const ms = await localModels();
        $("#lModel", el).innerHTML = ms.map((m) => `<option ${m === lsGet("ar-lmodel", "") ? "selected" : ""}>${esc(m)}</option>`).join("") || `<option value="">No models installed</option>`;
        $("#keyMsg", el).textContent = `${ms.length} model${ms.length === 1 ? "" : "s"} found.`;
      } catch (err) { $("#keyMsg", el).textContent = aiError(err); }
    };
    $("#lSave", el).onclick = () => { lsSet("ar-lbase", $("#lbaseIn", el).value.trim()); lsSet("ar-lmodel", $("#lModel", el).value); toast("Local model selected"); route(); };
    $("#lTest", el).onclick = async () => {
      $("#keyMsg", el).textContent = "Testing…";
      try { const t = await localChatCompletion([{ role: "user", content: "Reply with the single word: ok" }]); $("#keyMsg", el).textContent = `Works · ${lsGet("ar-lmodel", "")} replied “${t.trim().slice(0, 30)}”`; }
      catch (err) { $("#keyMsg", el).textContent = aiError(err); }
    };
  }
  if ($("#keySave", el)) $("#keySave", el).onclick = () => {
    const v = $("#keyIn", el).value.trim(); lsSet(keyName, v); if (prov === "gemini") lsSet("ar-gmodel", "");
    toast(v ? "Key saved" : "Key removed"); route();
  };
  if ($("#keyClear", el)) $("#keyClear", el).onclick = () => { localStorage.removeItem(keyName); toast("Key removed"); route(); };
  if ($("#keyTest", el)) $("#keyTest", el).onclick = async () => {
    $("#keyMsg", el).textContent = "Testing…";
    try {
      if (prov === "gemini") {
        lsSet("ar-gmodel", "");
        const m = await geminiModel();
        const c = await gemini({ contents: [{ role: "user", parts: [{ text: "Reply with the single word: ok" }] }] });
        $("#keyMsg", el).textContent = `Key works · model ${m} · replied “${(c.content?.parts || []).map((p) => p.text || "").join("").trim().slice(0, 20)}”`;
      } else { const c = await claude(); await c.models.retrieve(MODEL); $("#keyMsg", el).textContent = "Key works."; }
    } catch (err) { $("#keyMsg", el).textContent = aiError(err); }
  };
  $$("#autoSeg button", el).forEach((b) => (b.onclick = () => { lsSet("ar-auto", b.dataset.v === "1"); route(); }));
  $$("#themeSeg button", el).forEach((b) => (b.onclick = () => { lsSet("ar-theme", b.dataset.t); applyTheme(); applyPalette(pubPalette || lsGet("ar-palette-pending", null)?.palette || ""); route(); }));
  if ($("#installBtn", el)) $("#installBtn", el).onclick = async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; route(); };
  $("#bk", el).onclick = backup;
  $("#sySave", el).onclick = async () => {
    lsSet("ar-sync-repo", $("#syRepo", el).value.trim().replace(/^https:\/\/github.com\//, "").replace(/\/$/, ""));
    lsSet("ar-sync-token", $("#syTok", el).value.trim());
    $("#syMsg", el).textContent = "Syncing…";
    const msg = await syncLibrary(true);
    route(); // show Sync now / Turn off
    const m = $("#v-settings #syMsg"); if (m) m.textContent = msg;
  };
  if ($("#syNow", el)) $("#syNow", el).onclick = async () => { $("#syMsg", el).textContent = "Syncing…"; $("#syMsg", el).textContent = await syncLibrary(true); };
  if ($("#syOff", el)) $("#syOff", el).onclick = () => { localStorage.removeItem("ar-sync-repo"); localStorage.removeItem("ar-sync-token"); toast("Sync turned off on this device"); route(); };
  $("#syncSet", el).onclick = () => syncNow();
  $("#rs", el).onclick = () => $("#importFile").click();
}
/* colour palettes: the owner picks one in Admin; it is saved to the private repo and the next update
   copies it to data/look.json, which every visitor reads. Until then the owner's device shows it at once. */
const PALETTES = [["night", "Night (dark, green)", "#121212", "#36e07a"], ["", "Cream and electric blue", "#f7f3ec", "#4361ff"], ["paper", "Paper and ink", "#f5f6f8", "#1f3a8a"], ["lagoon", "Lagoon teal", "#eff6f5", "#0b6c65"], ["plum", "Plum and rose", "#f9f3f6", "#8b3a7e"], ["saffron", "Saffron", "#fbf4e8", "#a14a07"], ["forest", "Forest", "#f1f5ef", "#286f41"], ["violet", "Cosmic violet", "#f5f3fc", "#6a3fd4"], ["graphite", "Graphite", "#f3f3f4", "#27272a"]];
let pubPalette = ""; // the palette every visitor gets (data/look.json)
function applyPalette(p) {
  if (lsGet("ar-theme", "system") === "night") p = "night"; // this visitor chose the Night theme in Settings
  if (!PALETTES.some((x) => x[0] === p)) p = "";
  if (document.documentElement.classList.contains("app-mode")) { delete document.documentElement.dataset.palette; return; } // inside the Android app: always the app's own colours
  if (p) document.documentElement.dataset.palette = p; else delete document.documentElement.dataset.palette;
  lsSet("ar-palette", p);
}
async function loadPalette() {
  let pub = "";
  try { const r = await fetch("data/look.json?t=" + Date.now(), { cache: "no-store" }); if (r.ok) pub = (await r.json()).palette || ""; } catch { return; }
  const pend = lsGet("ar-palette-pending", null);
  if (pend && pend.palette !== pub && Date.now() - pend.at < 6 * 3600e3) return applyPalette(pend.palette); // just saved: waiting for the next update
  if (pend) lsSet("ar-palette-pending", null);
  pubPalette = pub;
  applyPalette(pub);
}
function applyTheme() {
  const t = lsGet("ar-theme", "system");
  if (t === "system") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t === "night" ? "dark" : t;
}

/* ---------------------------------------------------------------- boot */
applyTheme();
loadPalette();
updateLibCount();
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => {});
  const hadController = !!navigator.serviceWorker.controller; // only reload for updates, not the first install
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (hadController && !reloaded) { reloaded = true; location.reload(); } });
}
/* ---- laptop menu: the ☰ button hides it for a full-width page; the choice is remembered ---- */
function setRail(hidden) {
  document.documentElement.classList.toggle("rail-hidden", hidden);
  const b = document.querySelector(".rail-toggle"); if (!b) return;
  b.setAttribute("aria-expanded", String(!hidden));
  b.setAttribute("aria-label", hidden ? "Show menu" : "Hide menu"); b.title = hidden ? "Show menu" : "Hide menu";
  try { localStorage.setItem("ar-rail", hidden ? "hidden" : "shown"); } catch {}
}
document.querySelector(".rail-toggle")?.addEventListener("click", () => setRail(!document.documentElement.classList.contains("rail-hidden")));
setRail(document.documentElement.classList.contains("rail-hidden"));

(async function boot() {
  try { [S.index, S.stats] = await Promise.all([getJSON("data/index.json"), getJSON("data/stats.json")]); }
  catch { $("#v-today").innerHTML = `<div class="empty">Couldn't load data. Check your connection, or run the “Update arXiv data” workflow once.</div>`; return; }
  S.months = S.index.months.map((m) => m.month).sort();
  S.mainMonths = new Set(S.months);
  S.mainYears = new Set(S.index.years || []);
  S.mainOtherYears = new Set(S.index.other_years || []);
  S.mainOther = new Set(S.months.filter((m) => Object.keys(S.stats[m]?.other_days || {}).length));
  try { // long-term archive (second repository); the app works without it
    const [ai, as] = await Promise.all([getJSON(ARCH + "index.json"), getJSON(ARCH + "stats.json")]);
    S.arch = ai;
    S.archMonths = new Set(ai.months.map((x) => x.month));
    S.archYears = new Set(ai.years || []);
    S.archOtherYears = new Set(ai.other_years || []);
    S.archOther = new Set(ai.other_months || []);
    S.archPub = new Set((ai.published || []).map((x) => x.month));
    for (const m of S.archMonths) if (!S.stats[m] && as[m]) S.stats[m] = as[m];
    S.months = [...new Set([...S.months, ...S.archMonths])].sort();
  } catch { /* archive not reachable */ }
  S.days = S.months.flatMap((m) => Object.keys(S.stats[m]?.days || {})).sort();
  S.listDays = listDays();
  S.profile = null;
  if (ADMIN) await loadPrivate().catch(() => {});
  S.mainPub = new Set((S.index.published || []).map((x) => x.month));
  S.pubMonths = [...new Set([...S.mainPub, ...(S.archPub || [])])].sort();
  S.shortOf = Object.fromEntries((S.index.subtopics || []).map((s) => [s.label, s.short || s.label]));
  if (!window.renderMathInElement) await new Promise((r) => { window.addEventListener("load", r, { once: true }); setTimeout(r, 1500); });
  route();
})();
