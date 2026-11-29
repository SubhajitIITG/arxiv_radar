/* Flavor Radar – static front-end. Data lives in data/*.json (written by scripts/update.py). */
"use strict";

const CAT_ORDER = ["flavor", "eft", "neutrino", "dm", "baryo"];
const ALL_CATS = [...CAT_ORDER, "other"];
const CAT_DESC = {
  flavor: "B / D / K physics, CKM, rare and semileptonic decays, LFU anomalies, LFV, CP violation, g−2, EDMs",
  eft: "SMEFT, LEFT/WET, HEFT, HQET, NRQCD, SCET, ChPT, Wilson coefficients, matching & running, higher-dimension operators",
  neutrino: "Masses & mixing, oscillations, 0νββ, seesaw models, sterile neutrinos/HNLs, NSI, CEvNS, astro-neutrinos",
  dm: "WIMPs, freeze-in, axions/ALPs, dark sectors, direct & indirect detection, ultralight DM, PBHs",
  baryo: "Baryogenesis, leptogenesis, electroweak phase transitions, sphalerons, Affleck–Dine, GW signals",
};
const PAGE = 40;
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cssc = (k) => `var(--c-${k})`;

const S = {
  index: null, stats: null, months: [], cache: {}, days: [],
  saved: lsGet("fr-saved", {}), hiddenCats: new Set(lsGet("fr-hidden", [])),
  browse: null, page: 0, day: null, catName: {},
};

function lsGet(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } }

async function getJSON(url) {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error(url + " " + r.status);
  return r.json();
}
async function getMonth(m) {
  if (!S.cache[m]) S.cache[m] = getJSON(`data/papers/${m}.json`).catch(() => []);
  return S.cache[m];
}
function monthsBetween(a, b) {
  if (a > b) [a, b] = [b, a];
  return S.months.filter((m) => m >= a && m <= b);
}
async function getRange(a, b) {
  const ms = monthsBetween(a, b);
  return (await Promise.all(ms.map(getMonth))).flat();
}
const fmtMonth = (m) => new Date(m + "-15").toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const fmtMonthShort = (m) => new Date(m + "-15").toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
const fmtDay = (d) => new Date(d + "T12:00").toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

function typeset(el) {
  if (window.renderMathInElement) {
    try {
      renderMathInElement(el, {
        delimiters: [{ left: "$$", right: "$$", display: false }, { left: "$", right: "$", display: false }, { left: "\\(", right: "\\)", display: false }],
        throwOnError: false, ignoredClasses: ["texkey", "nomath"],
      });
    } catch { /* ignore */ }
  }
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), 1800);
}
async function copy(text, msg = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { showModal("Copy manually", text); }
}

/* ------------------------------------------------------------ paper card */
function authorsHTML(a, watch = []) {
  const w = new Set(watch);
  const fmt = (list) => list.map((x) => (w.has(x) ? `<b class="w">${esc(x)}</b>` : esc(x))).join(", ");
  if (a.length <= 6) return fmt(a);
  const shown = a.slice(0, 5), hidden = a.slice(5).filter((x) => w.has(x));
  return `${fmt([...shown, ...hidden])}, <span class="more" data-all="${esc(a.join(", "))}">+${a.length - 5 - hidden.length} more</span>`;
}
const isMatch = (p) => (p.match || 0) >= (S.profile?.threshold ?? 1e9);
function whyHTML(p) { return (p.why || []).length ? `<span class="why">${p.why.map((w) => `<span>${esc(w)}</span>`).join("")}</span>` : ""; }
function cardHTML(p, { showAbs = false } = {}) {
  const main = p.topics[0];
  const saved = !!S.saved[p.id];
  const cites = p.cites ?? null;
  const tags = p.topics.map((t, i) => `<span class="tag ${i === 0 ? "main" : ""}" style="--c:${cssc(t)}" data-topic="${t}" title="${i === 0 ? "main topic" : "also relevant"} · score ${p.scores[t]}">${esc(S.catName[t] || t)}</span>`).join("");
  const whyLine = isMatch(p) && (p.why || []).length ? `<div class="why" style="margin:-.2rem 0 .5rem">${p.why.map((w) => `<span data-theme-f="${esc(w)}">${esc(w)}</span>`).join("")}</div>` : "";
  const subs = p.subtopics.map((s) => `<span class="sub" data-sub="${esc(s)}">${esc(s)}</span>`).join("");
  const cross = p.cats.filter((c) => c !== p.primary).slice(0, 4).join(" ");
  return `<article class="card" style="--c:${cssc(main)}" data-id="${p.id}">
    <div class="card-top">
      <h3><a href="https://arxiv.org/abs/${p.id}" target="_blank" rel="noopener">${esc(p.title)}</a></h3>
      <button class="star ${saved ? "on" : ""}" data-star="${p.id}" title="Add to reading list">${saved ? "★" : "☆"}</button>
    </div>
    <div class="authors">${authorsHTML(p.authors, p.watch)}</div>
    <div class="meta">${isMatch(p) ? `<span class="match-badge" title="Matches your profile: ${esc((p.why || []).join(", ") || "followed author")}">🎯 for you · ${p.match}</span>` : ""}${(p.watch || []).length ? `<span class="watch-badge" title="Author you follow">👥 ${esc(p.watch.join(", "))}</span>` : ""}${tags}${subs}
      <span class="arch nomath">${p.id} · ${esc(p.primary)}${cross ? " (+" + esc(cross) + ")" : ""} · ${p.date}</span></div>
    ${whyLine}
    <div class="keys">
      <div><b>Aim</b><span>${esc(p.summary.aim)}</span></div>
      ${p.summary.result ? `<div><b>Result</b><span>${esc(p.summary.result)}</span></div>` : ""}
    </div>
    <div class="cite-row">
      <span class="cnt ${cites >= 10 ? "hot" : ""}" title="INSPIRE citation count">${cites === null ? "⧗ not yet on INSPIRE" : `📈 ${cites} citation${cites === 1 ? "" : "s"}`}</span>
      ${p.texkey ? `<span class="texkey" data-copy="\\cite{${esc(p.texkey)}}" title="Copy \\cite{…}">\\cite{${esc(p.texkey)}}</span>` : ""}
      ${p.journal ? `<span class="jr">✓ ${esc(p.journal)}</span>` : ""}
      <span class="grow"></span>
      <a href="https://arxiv.org/pdf/${p.id}" target="_blank" rel="noopener">PDF</a>
      <a href="https://inspirehep.net/${p.inspire ? "literature/" + p.inspire : "search?p=arxiv:" + p.id}" target="_blank" rel="noopener">INSPIRE</a>
      <button class="link" data-bib="${p.id}">Cite</button>
      <button class="link" data-abs>${showAbs ? "Hide abstract" : "Abstract"}</button>
    </div>
    <div class="abs" ${showAbs ? "" : "hidden"}>${esc(p.abstract)}${p.comment ? `<div class="muted small" style="margin-top:.4rem">Comment: ${esc(p.comment)}</div>` : ""}</div>
  </article>`;
}
const PAPER_BY_ID = new Map();
function remember(list) { list.forEach((p) => PAPER_BY_ID.set(p.id, p)); }

document.addEventListener("click", async (e) => {
  const t = e.target.closest("[data-star],[data-bib],[data-abs],[data-topic],[data-sub],[data-copy],.more,[data-phrase],[data-goto],[data-jump],[data-theme-f]");
  if (!t) return;
  if (t.dataset.jump) {
    e.preventDefault();
    const el = $(`.card[data-id="${t.dataset.jump}"]`);
    if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.animate([{ outline: "3px solid var(--accent)" }, { outline: "3px solid transparent" }], 1600); }
    return;
  }
  if (t.dataset.themeF) return go("radar", { win: 120, theme: t.dataset.themeF });
  if (t.dataset.star) return toggleSave(t.dataset.star, t);
  if (t.dataset.bib) return openBib(t.dataset.bib);
  if (t.hasAttribute("data-abs")) {
    const abs = $(".abs", t.closest(".card")); abs.hidden = !abs.hidden;
    t.textContent = abs.hidden ? "Abstract" : "Hide abstract"; return;
  }
  if (t.dataset.copy) return copy(t.dataset.copy, "Copied " + t.dataset.copy);
  if (t.classList.contains("more")) { t.parentElement.innerHTML = esc(t.dataset.all); return; }
  const all = { from: S.months[0], to: S.months.at(-1) };
  if (t.dataset.topic && !t.closest(".filters")) return go("browse", { ...all, topics: t.dataset.topic });
  if (t.dataset.sub) return go("browse", { ...all, sub: t.dataset.sub });
  if (t.dataset.phrase) return go("browse", { from: t.dataset.m, to: t.dataset.m, q: t.dataset.phrase });
  if (t.dataset.goto) return go("browse", JSON.parse(t.dataset.goto));
});

function toggleSave(id, btn) {
  const p = PAPER_BY_ID.get(id);
  if (S.saved[id]) delete S.saved[id];
  else if (p) S.saved[id] = p;
  lsSet("fr-saved", S.saved);
  $$(`[data-star="${id}"]`).forEach((b) => { b.classList.toggle("on", !!S.saved[id]); b.textContent = S.saved[id] ? "★" : "☆"; });
  updateSavedCount();
  if (location.hash.startsWith("#saved")) renderSaved();
  toast(S.saved[id] ? "Added to reading list" : "Removed");
}
function updateSavedCount() { const n = Object.keys(S.saved).length; $("#savedCount").textContent = n || ""; }

/* ------------------------------------------------------------ BibTeX */
function localBib(p) {
  const key = p.texkey || `arXiv:${p.id}`;
  const authors = p.authors.length > 15 ? p.authors.slice(0, 15).join(" and ") + " and others" : p.authors.join(" and ");
  const lines = [
    `@article{${key},`,
    `    author = "${authors}",`,
    `    title = "{${p.title.replace(/"/g, "''")}}",`,
    `    eprint = "${p.id}",`,
    `    archivePrefix = "arXiv",`,
    `    primaryClass = "${p.primary}",`,
  ];
  if (p.doi) lines.push(`    doi = "${p.doi}",`);
  if (p.journal) lines.push(`    note = "${p.journal}",`);
  lines.push(`    year = "${p.date.slice(0, 4)}"`, "}");
  return lines.join("\n");
}
async function openBib(id) {
  const p = PAPER_BY_ID.get(id) || S.saved[id];
  showModal(`BibTeX · arXiv:${id}`, "Fetching from INSPIRE…");
  try {
    const r = await fetch(`https://inspirehep.net/api/literature?q=arxiv:${id}&format=bibtex`);
    const txt = (await r.text()).trim();
    if (r.ok && txt.startsWith("@")) { $("#modalBody").textContent = txt; return; }
  } catch { /* fall through */ }
  $("#modalBody").textContent = (p ? localBib(p) : "") + "\n\n% INSPIRE record not available yet – generated from arXiv metadata";
}
function showModal(title, body) {
  $("#modalTitle").textContent = title; $("#modalBody").textContent = body; $("#modal").hidden = false;
}
$("#modalClose").onclick = () => ($("#modal").hidden = true);
$("#modal").onclick = (e) => { if (e.target.id === "modal") $("#modal").hidden = true; };
$("#modalCopy").onclick = () => copy($("#modalBody").textContent);
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#modal").hidden = true; });
function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ------------------------------------------------------------ routing */
function parseHash() {
  const [tab, qs] = location.hash.slice(1).split("?");
  return { tab: tab || "daily", params: Object.fromEntries(new URLSearchParams(qs || "")) };
}
function go(tab, params) {
  const qs = params ? "?" + new URLSearchParams(Object.entries(params).filter(([, v]) => v !== "" && v != null)).toString() : "";
  location.hash = tab + (qs.length > 1 ? qs : "");
}
window.addEventListener("hashchange", route);
function route() {
  const { tab, params } = parseHash();
  const valid = ["daily", "radar", "browse", "hot", "saved", "about"].includes(tab) ? tab : "daily";
  $$(".view").forEach((v) => (v.hidden = v.id !== "view-" + valid));
  $$("#tabs a").forEach((a) => a.classList.toggle("active", a.dataset.tab === valid));
  ({ daily: renderDaily, radar: renderRadar, browse: renderBrowse, hot: renderHot, saved: renderSaved, about: renderAbout })[valid](params);
}

/* ------------------------------------------------------------ DAILY */
function catChips(container, counts, onToggle) {
  container.innerHTML = CAT_ORDER.map((k) => `<span class="cat-chip ${S.hiddenCats.has(k) ? "off" : "on"}" style="--c:${cssc(k)}" data-k="${k}">
    <span class="dot"></span>${esc(S.catName[k])} <b>${counts[k] || 0}</b></span>`).join("");
  $$(".cat-chip", container).forEach((c) => (c.onclick = () => {
    const k = c.dataset.k; S.hiddenCats.has(k) ? S.hiddenCats.delete(k) : S.hiddenCats.add(k);
    lsSet("fr-hidden", [...S.hiddenCats]); onToggle();
  }));
}
async function renderDaily(params) {
  const day = params.d && S.days.includes(params.d) ? params.d : S.day || S.days.at(-1);
  if (!day) { $("#dayTitle").textContent = "No data yet"; $("#dayList").innerHTML = `<div class="empty">Run the “Update arXiv data” workflow once to fill the site.</div>`; return; }
  S.day = day;
  const sel = $("#daySelect");
  if (!sel.options.length) {
    sel.innerHTML = [...S.days].reverse().map((d) => `<option value="${d}">${d}</option>`).join("");
    sel.onchange = () => go("daily", { d: sel.value });
    $("#dayPrev").onclick = () => { const i = S.days.indexOf(S.day); if (i > 0) go("daily", { d: S.days[i - 1] }); };
    $("#dayNext").onclick = () => { const i = S.days.indexOf(S.day); if (i < S.days.length - 1) go("daily", { d: S.days[i + 1] }); };
  }
  sel.value = day;
  $("#dayPrev").disabled = S.days.indexOf(day) === 0;
  $("#dayNext").disabled = S.days.indexOf(day) === S.days.length - 1;
  const papers = (await getMonth(day.slice(0, 7))).filter((p) => p.date === day);
  remember(papers);
  $("#dayTitle").textContent = fmtDay(day);
  $("#daySub").textContent = `${papers.length} relevant papers submitted this day · sorted by main topic, strongest match first`;
  const counts = {}; papers.forEach((p) => p.topics.forEach((t) => (counts[t] = (counts[t] || 0) + 1)));
  const fy = papers.filter(isMatch).sort((a, b) => b.match - a.match);
  $("#dayForYou").innerHTML = fy.length ? `<div class="foryou"><h2>🎯 For you today <small class="muted">${fy.length} paper${fy.length > 1 ? "s" : ""} matching your research profile</small></h2>` +
    fy.slice(0, 10).map((p) => `<div class="fy-row"><span class="fy-score" title="match score">${p.match}</span><div><a href="#" data-jump="${p.id}">${esc(p.title)}</a>
      ${(p.watch || []).length ? `<span class="watch-badge" style="font-size:.74rem">👥 ${esc(p.watch.join(", "))}</span>` : ""}<br>${whyHTML(p)}</div></div>`).join("") +
    (fy.length > 10 ? `<div class="muted small" style="margin-top:.4rem">+${fy.length - 10} more · see 🎯 My radar</div>` : "") + "</div>" : "";
  typeset($("#dayForYou"));
  const draw = () => {
    catChips($("#dayCats"), counts, draw);
    const html = ALL_CATS.filter((k) => !S.hiddenCats.has(k)).map((k) => {
      const ps = papers.filter((p) => p.topics[0] === k).sort((a, b) => (b.scores[k] - a.scores[k]) || ((b.match || 0) - (a.match || 0)));
      if (!ps.length) return "";
      return `<h2 class="sec-h" style="--c:${cssc(k)}"><span class="bar"></span>${esc(S.catName[k])} <small>${ps.length} main · ${counts[k]} total</small></h2>` + ps.map((p) => cardHTML(p)).join("");
    }).join("");
    $("#dayList").innerHTML = html || `<div class="empty">Nothing in the selected areas on this day.</div>`;
    typeset($("#dayList"));
  };
  draw();
}

/* ------------------------------------------------------------ BROWSE */
function browseParams(p) {
  const last = S.months.at(-1);
  return {
    from: S.months.includes(p.from) ? p.from : (S.months.at(-3) || last),
    to: S.months.includes(p.to) ? p.to : last,
    topics: p.topics ? p.topics.split(",").filter((t) => CAT_ORDER.includes(t)) : [],
    sub: p.sub || "", arch: p.arch || "", q: p.q || "", minc: +p.minc || 0,
    sort: p.sort || "new", primary: p.primary === "1", mine: p.mine === "1", page: +p.page || 0,
  };
}
function browseToHash(b) {
  return { from: b.from, to: b.to, topics: b.topics.join(","), sub: b.sub, arch: b.arch, q: b.q,
    minc: b.minc || "", sort: b.sort === "new" ? "" : b.sort, primary: b.primary ? "1" : "", mine: b.mine ? "1" : "", page: b.page || "" };
}
let browseInit = false;
function initBrowseForm() {
  if (browseInit) return; browseInit = true;
  const opts = [...S.months].reverse().map((m) => `<option value="${m}">${fmtMonth(m)}</option>`).join("");
  $("#fFrom").innerHTML = opts; $("#fTo").innerHTML = opts;
  $("#fSub").innerHTML += CAT_ORDER.map((k) => `<optgroup label="${esc(S.catName[k])}">` +
    S.index.subtopics.filter((s) => s.cat === k).map((s) => `<option>${esc(s.label)}</option>`).join("") + "</optgroup>").join("");
  $("#fTopics").innerHTML = CAT_ORDER.map((k) => `<span class="cat-chip" style="--c:${cssc(k)}" data-topic-f="${k}"><span class="dot"></span>${esc(S.catName[k])}</span>`).join("");
  const push = (patch = {}) => {
    const b = { ...S.browse, ...patch };
    if (!("page" in patch)) b.page = 0;
    go("browse", browseToHash(b));
  };
  $("#fFrom").onchange = (e) => push({ from: e.target.value });
  $("#fTo").onchange = (e) => push({ to: e.target.value });
  $("#fSub").onchange = (e) => push({ sub: e.target.value });
  $("#fArch").onchange = (e) => push({ arch: e.target.value });
  $("#fSort").onchange = (e) => push({ sort: e.target.value });
  $("#fCites").onchange = (e) => push({ minc: +e.target.value || 0 });
  $("#fPrimaryOnly").onchange = (e) => push({ primary: e.target.checked });
  $("#fMine").onchange = (e) => push({ mine: e.target.checked });
  let tm; $("#fText").oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => push({ q: e.target.value.trim() }), 350); };
  $$("[data-topic-f]").forEach((c) => (c.onclick = () => {
    const k = c.dataset.topicF, t = new Set(S.browse.topics);
    t.has(k) ? t.delete(k) : t.add(k); push({ topics: [...t] });
  }));
  $("#fReset").onclick = () => go("browse", {});
  $$(".quick [data-q]").forEach((b) => (b.onclick = () => {
    const n = +b.dataset.q; const to = S.months.at(-1);
    const from = n === 0 ? S.months[0] : S.months[Math.max(0, S.months.length - n)];
    push({ from, to });
  }));
  $("#exportBib").onclick = () => download(`flavor-radar-${S.browse.from}_${S.browse.to}.bib`, (S.results || []).map(localBib).join("\n\n"));
  $("#copyIds").onclick = () => copy((S.results || []).map((p) => p.id).join("\n"), `Copied ${(S.results || []).length} IDs`);
  $("#copyLink").onclick = () => copy(location.href, "Link copied");
}
function matchText(p, q) {
  if (!q) return true;
  const hay = (p.title + " " + p.abstract + " " + p.authors.join(" ") + " " + p.id + " " + p.subtopics.join(" ")).toLowerCase();
  return q.toLowerCase().split(/\s+(?=(?:[^"]*"[^"]*")*[^"]*$)/).every((w) => hay.includes(w.replace(/"/g, "")));
}
async function renderBrowse(params) {
  initBrowseForm();
  const b = (S.browse = browseParams(params));
  $("#fFrom").value = b.from; $("#fTo").value = b.to; $("#fSub").value = b.sub; $("#fArch").value = b.arch;
  $("#fSort").value = b.sort; $("#fCites").value = b.minc; $("#fPrimaryOnly").checked = b.primary; $("#fMine").checked = b.mine;
  if (document.activeElement !== $("#fText")) $("#fText").value = b.q;
  $$("[data-topic-f]").forEach((c) => { const on = b.topics.includes(c.dataset.topicF); c.classList.toggle("on", on); c.classList.toggle("off", b.topics.length > 0 && !on); });
  $("#browseList").innerHTML = `<div class="loading">Loading…</div>`;
  const all = await getRange(b.from, b.to);
  let res = all.filter((p) => (b.topics.length || p.topics[0] !== "other" || b.mine || b.q) &&
    (!b.topics.length || (b.primary ? b.topics.includes(p.topics[0]) : p.topics.some((t) => b.topics.includes(t)))) &&
    (!b.sub || p.subtopics.includes(b.sub)) &&
    (!b.arch || p.cats.includes(b.arch)) &&
    (!b.minc || (p.cites || 0) >= b.minc) && (!b.mine || isMatch(p)) && matchText(p, b.q));
  const score = (p) => (b.topics.length ? Math.max(...b.topics.map((t) => p.scores[t] || 0)) : Math.max(...Object.values(p.scores)));
  const sorters = { new: (x, y) => y.date.localeCompare(x.date) || y.id.localeCompare(x.id), old: (x, y) => x.date.localeCompare(y.date) || x.id.localeCompare(y.id),
    cites: (x, y) => (y.cites || 0) - (x.cites || 0), score: (x, y) => score(y) - score(x), match: (x, y) => (y.match || 0) - (x.match || 0) };
  res.sort(sorters[b.sort] || sorters.new);
  S.results = res; remember(res);
  const [f, t] = b.from <= b.to ? [b.from, b.to] : [b.to, b.from];
  const what = (b.topics.length ? b.topics.map((k) => S.catName[k]).join(" + ") : "all areas") + (b.mine ? " · 🎯 matching my research" : "");
  $("#resCount").innerHTML = `<b>${res.length}</b> papers · ${esc(what)}${b.sub ? " · " + esc(b.sub) : ""} · ${fmtMonth(f)} – ${fmtMonth(t)}`;
  // per-month mini chart
  const ms = monthsBetween(f, t);
  if (ms.length > 1) {
    const cnt = ms.map((m) => res.filter((p) => p.date.startsWith(m)).length);
    $("#browseChart").innerHTML = `<div class="panel">${barChart(ms.map(fmtMonthShort), cnt, b.topics.length === 1 ? cssc(b.topics[0]) : "var(--accent)", 110)}</div>`;
  } else $("#browseChart").innerHTML = "";
  const pages = Math.ceil(res.length / PAGE);
  b.page = Math.min(b.page, Math.max(0, pages - 1));
  $("#browseList").innerHTML = res.slice(b.page * PAGE, (b.page + 1) * PAGE).map((p) => cardHTML(p)).join("") || `<div class="empty">No papers match these filters.</div>`;
  typeset($("#browseList"));
  $("#pager").innerHTML = pages > 1 ? Array.from({ length: pages }, (_, i) => `<button class="btn ${i === b.page ? "primary" : ""}" data-page="${i}">${i + 1}</button>`).join("") : "";
  $$("#pager [data-page]").forEach((x) => (x.onclick = () => { go("browse", browseToHash({ ...b, page: +x.dataset.page })); window.scrollTo(0, 0); }));
}

/* ------------------------------------------------------------ charts */
let tipEl;
function tip(e, text) {
  if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "chart-tip"; document.body.appendChild(tipEl); }
  if (!text) { tipEl.hidden = true; return; }
  tipEl.hidden = false; tipEl.textContent = text;
  tipEl.style.left = Math.min(e.clientX + 12, innerWidth - tipEl.offsetWidth - 8) + "px"; tipEl.style.top = e.clientY - 34 + "px";
}
document.addEventListener("mouseover", (e) => { const t = e.target.closest("[data-tip]"); if (t) tip(e, t.dataset.tip); });
document.addEventListener("mousemove", (e) => { const t = e.target.closest("[data-tip]"); tip(e, t ? t.dataset.tip : null); });

function barChart(labels, values, color, h = 120) {
  const W = 760, pad = 22, n = values.length, max = Math.max(1, ...values);
  const bw = (W - 2 * pad) / n;
  const step = Math.ceil(n / 14);
  const bars = values.map((v, i) => {
    const bh = (v / max) * (h - 34);
    return `<rect x="${pad + i * bw + bw * 0.15}" y="${h - 18 - bh}" width="${bw * 0.7}" height="${Math.max(bh, 0.5)}" rx="3" fill="${color}" data-tip="${esc(labels[i])}: ${v}"/>` +
      (i % step === 0 ? `<text x="${pad + i * bw + bw / 2}" y="${h - 4}" font-size="10" text-anchor="middle">${esc(labels[i])}</text>` : "") +
      (n <= 14 && v ? `<text x="${pad + i * bw + bw / 2}" y="${h - 22 - bh}" font-size="10" text-anchor="middle">${v}</text>` : "");
  }).join("");
  return `<svg viewBox="0 0 ${W} ${h}" width="100%" role="img">${bars}</svg>`;
}
function lineChart(months, series) {
  const W = 560, H = 230, L = 34, R = 10, T = 12, B = 26;
  const max = Math.max(1, ...series.flatMap((s) => s.values));
  const x = (i) => L + (months.length === 1 ? (W - L - R) / 2 : (i * (W - L - R)) / (months.length - 1));
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(f * max));
  let g = [...new Set(ticks)].map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--border)"/><text x="${L - 6}" y="${y(v) + 3}" font-size="10" text-anchor="end">${v}</text>`).join("");
  const step = Math.ceil(months.length / 8);
  g += months.map((m, i) => (i % step === 0 || i === months.length - 1 ? `<text x="${x(i)}" y="${H - 8}" font-size="10" text-anchor="${i === months.length - 1 && months.length > 1 ? "end" : i === 0 && months.length > 1 ? "start" : "middle"}">${fmtMonthShort(m)}</text>` : "")).join("");
  g += series.map((s) => `<polyline fill="none" stroke="${s.color}" stroke-width="2.2" stroke-linejoin="round" points="${s.values.map((v, i) => x(i) + "," + y(v)).join(" ")}"/>` +
    s.values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${s.color}" data-tip="${esc(s.name)} · ${fmtMonthShort(months[i])}: ${v}"/>`).join("")).join("");
  const legend = `<div class="legend">${series.map((s) => `<span style="--c:${s.color}"><i></i>${esc(s.name)}</span>`).join("")}</div>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img">${g}</svg>${legend}`;
}

/* ------------------------------------------------------------ HOT */
async function renderHot(params) {
  const sel = $("#hotMonth");
  if (!sel.options.length) {
    sel.innerHTML = [...S.months].reverse().map((m) => `<option value="${m}">${fmtMonth(m)}</option>`).join("");
    sel.onchange = () => go("hot", { m: sel.value });
  }
  const m = S.months.includes(params.m) ? params.m : S.months.at(-1);
  if (!m) return;
  sel.value = m;
  const st = S.stats[m], i = S.months.indexOf(m), prevM = S.months[i - 1], pv = prevM ? S.stats[prevM] : null;
  // scale the previous month to the same number of active days (fair for a month in progress)
  const nDays = (x) => Math.max(1, Object.keys(x.days).length);
  const scale = pv ? nDays(st) / nDays(pv) : 1;
  const prevSub = Object.fromEntries((pv?.subtopics || []).map((s) => [s.label, Math.round(s.n * scale)]));
  // normalise partial months: compare papers per active day
  const rate = (s) => s.total / Math.max(1, Object.keys(s.days).length);
  const dTot = pv ? ((rate(st) / rate(pv) - 1) * 100) : null;
  const topCat = CAT_ORDER.slice().sort((a, b) => (st.categories[b] || 0) - (st.categories[a] || 0))[0];
  // hottest = count weighted by growth
  const heat = st.subtopics.map((s) => ({ ...s, heat: s.n * Math.log2(2 + (s.n - (prevSub[s.label] || 0)) / Math.max(3, prevSub[s.label] || 0)) })).sort((a, b) => b.heat - a.heat);
  const rising = st.subtopics.filter((s) => s.n >= 4).map((s) => ({ ...s, g: s.n / Math.max(1, prevSub[s.label] || 0) })).sort((a, b) => b.g - a.g)[0];
  const partial = m === S.months.at(-1) ? ` <span class="muted small">(month in progress)</span>` : "";
  $("#hotTiles").innerHTML = `
    <div class="tile"><div class="lab">Relevant papers${partial}</div><div class="val">${st.total}</div>
      ${dTot !== null ? `<div class="d ${dTot >= 0 ? "up" : "down"}">${dTot >= 0 ? "▲" : "▼"} ${Math.abs(dTot).toFixed(0)}% papers/day vs ${fmtMonthShort(prevM)}</div>` : ""}</div>
    <div class="tile"><div class="lab">🔥 Hottest topic</div><div class="val sm">${esc(heat[0]?.label || "—")}</div><div class="d muted">${heat[0]?.n || 0} papers</div></div>
    <div class="tile"><div class="lab">🚀 Fastest rising</div><div class="val sm">${esc(rising?.label || "—")}</div><div class="d up">${rising ? `${prevSub[rising.label] || 0} → ${rising.n}` : ""}</div></div>
    <div class="tile"><div class="lab">Busiest area</div><div class="val sm" style="color:${cssc(topCat)}">${esc(S.catName[topCat])}</div><div class="d muted">${st.categories[topCat] || 0} papers · ${CAT_ORDER.filter((k) => k !== topCat).map((k) => `${esc(S.catName[k].split(" ")[0])} ${st.categories[k] || 0}`).join(" · ")}</div></div>`;
  const maxN = Math.max(1, ...st.subtopics.map((s) => s.n));
  $("#hotSubs").innerHTML = st.subtopics.slice(0, 26).map((s) => {
    const d = s.n - (prevSub[s.label] || 0);
    const dd = pv ? `<small class="${d > 0 ? "up" : d < 0 ? "down" : "muted"}">${d > 0 ? "▲" + d : d < 0 ? "▼" + -d : "–"}</small>` : "";
    return `<div class="hbar" style="--c:${cssc(s.cat)}" data-goto='${esc(JSON.stringify({ from: m, to: m, sub: s.label }))}' data-tip="${esc(s.label)}: ${s.n} papers${pv ? ` (${prevSub[s.label] || 0} expected from ${fmtMonthShort(prevM)} rate)` : ""} – click to list">
      <span class="nm">${esc(s.label)}</span><span class="track"><span class="fill" style="display:block;width:${(100 * s.n) / maxN}%"></span></span><span class="n">${s.n}${dd}</span></div>`;
  }).join("") || `<div class="empty">No data</div>`;
  const prevProf = pv?.profile || {};
  const prof = (S.profile?.clusters || []).map((lab) => ({ label: lab, n: st.profile?.[lab] || 0, prev: Math.round((prevProf[lab] || 0) * scale) })).sort((a, b) => b.n - a.n);
  const maxPr = Math.max(1, ...prof.map((x) => x.n));
  $("#hotProfile").innerHTML = prof.map((x) => {
    const d = x.n - x.prev;
    return `<div class="hbar" style="--c:var(--accent)" data-goto='${esc(JSON.stringify({ from: m, to: m, mine: "1", sort: "match", q: "" }))}' data-tip="${esc(x.label)}: ${x.n} papers${pv ? ` (${x.prev} expected)` : ""}">
      <span class="nm">${esc(x.label)}</span><span class="track"><span class="fill" style="display:block;width:${(100 * x.n) / maxPr}%"></span></span>
      <span class="n">${x.n}${pv ? `<small class="${d > 0 ? "up" : d < 0 ? "down" : "muted"}">${d > 0 ? "▲" + d : d < 0 ? "▼" + -d : "–"}</small>` : ""}</span></div>`;
  }).join("") + `<div class="muted small" style="grid-column:1/-1;margin-top:.5rem">${st.n_match || 0} papers this month matched your profile above the threshold.</div>`;
  const win = S.months.slice(Math.max(0, i - 11), i + 1);
  $("#hotTrend").innerHTML = lineChart(win, CAT_ORDER.map((k) => ({ name: S.catName[k], color: cssc(k), values: win.map((mm) => S.stats[mm].categories[k] || 0) })));
  const maxP = Math.max(1, ...st.trending.map((t) => t.n));
  $("#hotPhrases").innerHTML = st.trending.map((t) => `<span class="phrase" style="font-size:${(0.78 + 0.5 * Math.sqrt(t.n / maxP)).toFixed(2)}rem" data-phrase="${esc(t.phrase)}" data-m="${m}" data-tip="${t.n} papers · ×${t.lift} vs previous months">${esc(t.phrase)}${t.lift >= 2 && i > 0 ? '<span class="lift">▲</span>' : ""}</span>`).join("");
  $("#hotCited").innerHTML = st.top_cited.map((p) => `<li><a href="https://arxiv.org/abs/${p.id}" target="_blank" rel="noopener">${esc(p.title)}</a><span class="c">${p.cites} cites</span></li>`).join("") || `<li class="muted">No citations yet</li>`;
  $("#hotAuthors").innerHTML = st.authors.slice(0, 10).map(([a, n]) => `<li><button class="link" data-goto='${esc(JSON.stringify({ from: m, to: m, q: a }))}'>${esc(a)}</button><span class="c">${n} papers</span></li>`).join("");
  const days = Object.keys(st.days);
  $("#hotDays").innerHTML = barChart(days.map((d) => d.slice(8)), days.map((d) => st.days[d]), "var(--accent)", 120);
  typeset($("#hotCited")); typeset($("#hotPhrases"));
}

/* ------------------------------------------------------------ RADAR */
let citingData = null;
async function renderRadar(params) {
  const win = [7, 14, 30, 60, 120].includes(+params.win) ? +params.win : 14;
  const theme = params.theme || "";
  const limit = +params.n || 30;
  $("#radarWin").value = String(win);
  $("#radarWin").onchange = (e) => go("radar", { win: e.target.value, theme });
  const last = S.days.at(-1);
  if (!last) return;
  const since = new Date(new Date(last + "T12:00") - (win - 1) * 864e5).toISOString().slice(0, 10);
  const ms = S.months.filter((m) => m >= since.slice(0, 7));
  const all = (await Promise.all(ms.map(getMonth))).flat().filter((p) => p.date >= since);
  remember(all);
  const matches = all.filter(isMatch);
  // theme chips
  const counts = {}; matches.forEach((p) => (p.why || []).forEach((w) => (counts[w] = (counts[w] || 0) + 1)));
  $("#radarThemes").innerHTML = `<span class="cat-chip ${theme ? "off" : "on"}" data-th="">All themes <b>${matches.length}</b></span>` +
    (S.profile?.clusters || []).filter((c) => counts[c]).sort((a, b) => counts[b] - counts[a])
      .map((c) => `<span class="cat-chip ${theme === c ? "on" : theme ? "off" : ""}" data-th="${esc(c)}">${esc(c)} <b>${counts[c]}</b></span>`).join("");
  $$("#radarThemes [data-th]").forEach((el) => (el.onclick = () => go("radar", { win, theme: el.dataset.th })));
  const list = matches.filter((p) => !theme || (p.why || []).includes(theme)).sort((a, b) => b.match - a.match || b.date.localeCompare(a.date));
  $("#radarCount").textContent = `${list.length} papers · since ${since}`;
  $("#radarList").innerHTML = list.slice(0, limit).map((p) => cardHTML(p)).join("") || `<div class="empty">No matching papers in this window.</div>`;
  $("#radarMore").innerHTML = list.length > limit ? `<button class="btn" id="radarMoreBtn">Show more (${list.length - limit} left)</button>` : "";
  if ($("#radarMoreBtn")) $("#radarMoreBtn").onclick = () => go("radar", { win, theme, n: limit + 30 });
  typeset($("#radarList"));
  // followed authors
  const w = all.filter((p) => (p.watch || []).length).sort((a, b) => b.date.localeCompare(a.date));
  $("#watchList").innerHTML = w.map((p) => `<div class="it"><a href="https://arxiv.org/abs/${p.id}" target="_blank" rel="noopener">${esc(p.title)}</a>
    <div class="sm">${esc(p.watch.join(", "))} · ${p.date}</div></div>`).join("") || `<div class="muted">No papers from followed authors in this window. Edit <code>WATCH_AUTHORS</code> in scripts/my_profile.py.</div>`;
  // citing
  if (!citingData) citingData = await getJSON("data/citing.json").catch(() => null);
  if (citingData) {
    const cs = citingData.papers;
    const ext = cs.filter((c) => !c.self).length;
    $("#citingSub").textContent = `${cs.length} since ${citingData.since} (${ext} by others)`;
    $("#citingList").innerHTML = cs.map((c) => `<div class="it">
      <a href="${c.id ? "https://arxiv.org/abs/" + c.id : "https://inspirehep.net/literature/" + c.inspire}" target="_blank" rel="noopener">${esc(c.title)}</a>${c.self ? '<span class="self">self</span>' : ""}
      <div class="sm">${esc(c.authors.slice(0, 3).map((a) => a.split(",")[0]).join(", "))}${c.n_authors > 3 ? " et al." : ""} · ${c.date}</div>
      <div class="sm">cites: ${c.refers.map((r) => `<a href="https://arxiv.org/abs/${r}" target="_blank" rel="noopener" title="${esc(citingData.titles[r] || "")}">${r}</a>`).join(", ")}</div></div>`).join("") || `<div class="muted">No new citations in this period.</div>`;
    typeset($("#citingList"));
  } else $("#citingList").innerHTML = `<div class="muted">Not available yet – runs with the next daily update.</div>`;
}

/* ------------------------------------------------------------ SAVED / ABOUT */
function renderSaved() {
  const ps = Object.values(S.saved).sort((a, b) => b.date.localeCompare(a.date));
  remember(ps);
  $("#savedList").innerHTML = ps.map((p) => cardHTML(p)).join("") || `<div class="empty">☆ Star a paper to keep it here.</div>`;
  typeset($("#savedList"));
  $("#savedBib").onclick = () => download("reading-list.bib", ps.map(localBib).join("\n\n"));
  $("#savedClear").onclick = () => { if (confirm("Clear the reading list?")) { S.saved = {}; lsSet("fr-saved", {}); updateSavedCount(); renderSaved(); } };
}
function renderAbout() {
  $("#aboutCats").innerHTML = CAT_ORDER.map((k) => `<div class="about-cat" style="--c:${cssc(k)}"><b>${esc(S.catName[k])}</b>: ${esc(CAT_DESC[k])}</div>`).join("");
  $("#aboutUpdated").textContent = `Last update: ${S.index.updated} · ${S.index.months.reduce((a, m) => a + m.total, 0)} papers stored, covering ${fmtMonth(S.months[0])} – ${fmtMonth(S.months.at(-1))}.`;
}

/* ------------------------------------------------------------ boot */
(function theme() {
  const saved = lsGet("fr-theme", null);
  if (saved) document.documentElement.dataset.theme = saved;
  $("#themeBtn").onclick = () => {
    const cur = document.documentElement.dataset.theme || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const nxt = cur === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nxt; lsSet("fr-theme", nxt);
  };
})();

(async function boot() {
  updateSavedCount();
  try {
    [S.index, S.stats] = await Promise.all([getJSON("data/index.json"), getJSON("data/stats.json")]);
  } catch (e) {
    $("#dayTitle").textContent = "No data yet";
    $("#dayList").innerHTML = `<div class="empty">Couldn’t load data/index.json. Run the “Update arXiv data” workflow once.</div>`;
    return;
  }
  S.catName = { ...S.index.categories, other: "Other (matches your profile)" };
  S.profile = S.index.profile || null;
  S.months = S.index.months.map((m) => m.month).sort();
  S.days = S.months.flatMap((m) => Object.keys(S.stats[m]?.days || {})).sort();
  $("#footUpdated").textContent = S.index.updated;
  // wait for KaTeX (deferred) before the first render so math is typeset
  if (!window.renderMathInElement) await new Promise((r) => { window.addEventListener("load", r, { once: true }); setTimeout(r, 1500); });
  route();
})();
