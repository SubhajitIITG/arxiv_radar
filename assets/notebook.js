/* Notebook (owner only): private pages of text and slides, stored in the private repo under private/notebook/.
   Uses privRead/privWrite/ghHeaders/ADMIN/PRIV_REPO from app.js and the pure helpers in notebook-core.js (NB). */

/* ================================================================ storage */
const NB_DIR = "notebook/";
const NBS = { showGone: {}, unfold: {}, status: "Saved", shas: {}, index: null, indexSha: null, timers: {}, dirty: new Map(), blobs: new Map(),
  open: new Map(), // pages opened or made in this tab, by id (their titles are newer than the index's)
  inflight: new Set(), again: new Set(), lastSave: {},
  minGap: 10000,          // at most one commit per page every 10 s while typing (GitHub limits commits per hour)
  indexGap: 60000, indexAt: {}, indexTimers: {}, // body text reaches the search index at most once a minute
  retryMs: [5000, 15000, 60000], retryN: 0, retryT: null };

function nbSetStatus(s) {
  NBS.status = s;
  const el = document.getElementById("nbStatus"); if (el) { el.textContent = s; el.dataset.state = s === "Saved" ? "ok" : s.startsWith("Offline") ? "off" : "busy"; }
}
const nbDraftKey = (id) => "ar-nb-draft-" + id;
function nbDraft(id) { try { return JSON.parse(localStorage.getItem(nbDraftKey(id)) || "null"); } catch { return null; } }
function nbKeepDraft(page) { try { localStorage.setItem(nbDraftKey(page.id), JSON.stringify(page)); } catch {} }
function nbDropDraft(page) { const d = nbDraft(page.id); if (d && (d.updated || 0) <= (page.updated || 0)) try { localStorage.removeItem(nbDraftKey(page.id)); } catch {} }
const nbIsNetErr = (e) => !e.status || e.status >= 500 || !navigator.onLine;
const nbIsConflict = (e) => e.status === 409 || e.status === 422;

async function nbLoadIndex() {
  const { data, sha } = await privRead(NB_DIR + "index.json");
  NBS.index = data && Array.isArray(data.pages) ? data.pages : []; NBS.indexSha = sha;
  return NBS.index;
}

const nbContent = (p) => JSON.stringify([p.title, p.date, p.labels, p.blocks, p.removed || {}]);
async function nbLoadPage(id) {
  const { data, sha } = await privRead(NB_DIR + `pages/${id}.json`);
  NBS.shas[id] = sha;
  const page = NB.pickDraft(data, nbDraft(id)); // a draft is merged with the server copy, never thrown away
  if (!page) return null;
  if (!data || nbContent(page) !== nbContent(data)) nbScheduleSave(page, 0); // the draft had notes the server lacks
  NBS.open.set(page.id, page);
  return page;
}

// write the index when what the list shows changes; body text only once per indexGap (fewer commits)
function nbIndexNeed(page) {
  if (!NBS.index || page.deleted) return "now";
  const old = NBS.index.find((e) => e.id === page.id), e = NB.pageEntry(page);
  if (!old) return "now";
  const key = (x) => JSON.stringify([x.title, x.date, x.labels, x.papers, x.parent || ""]);
  if (key(old) !== key(e)) return "now";
  if ((old.text ?? old.snippet) === (e.text ?? e.snippet) && old.snippet === e.snippet) return "no";
  return Date.now() - (NBS.indexAt[page.id] || 0) >= NBS.indexGap ? "now" : "later";
}
async function nbIndexPage(page) {
  clearTimeout(NBS.indexTimers[page.id]);
  const need = nbIndexNeed(page);
  if (need === "now") { await nbWriteIndexEntry(page); NBS.indexAt[page.id] = Date.now(); }
  else if (need === "later") {
    NBS.indexTimers[page.id] = setTimeout(() => nbIndexPage(page).catch(() => { NBS.indexAt[page.id] = 0; }),
      NBS.indexGap - (Date.now() - (NBS.indexAt[page.id] || 0)));
  }
}

// change the index with a function of its entries; refetch and redo on a conflict
async function nbIndexEdit(fn, message) {
  for (let i = 0; i < 4; i++) {
    if (!NBS.index || i > 0) await nbLoadIndex();
    const pages = fn(NBS.index.map((e) => ({ ...e })));
    pages.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.updated || 0) - (a.updated || 0));
    try { NBS.indexSha = await privWrite(NB_DIR + "index.json", { pages }, NBS.indexSha, message || "notebook: index"); NBS.index = pages; nbBuildPaperMap(); return; }
    catch (e) { if (!nbIsConflict(e)) throw e; }
  }
  throw new Error("Could not update the notebook index");
}
async function nbWriteIndexEntry(page) {
  const entry = NB.pageEntry(page);
  return nbIndexEdit((pages) => {
    const old = pages.find((e) => e.id === page.id), rest = pages.filter((e) => e.id !== page.id);
    if (!page.deleted) rest.push(old && old.trashed ? { ...entry, trashed: old.trashed } : entry); // a save never takes a page out of the trash
    return rest;
  });
}
const nbLive = () => (NBS.index || []).filter((e) => !e.trashed);
const nbTitleOf = (id) => (NBS.open.get(id) || {}).title || ((NBS.index || []).find((e) => e.id === id) || {}).title || "Untitled";

// take a merged copy into the live page object in place: the same block objects stay in page.blocks,
// so the note editors on screen (which hold those objects) keep writing into the page that gets saved
function nbAdopt(page, merged) {
  const before = JSON.stringify(page.blocks), live = new Map(page.blocks.map((b) => [b.id, b]));
  const blocks = merged.blocks.map((m) => {
    const l = live.get(m.id); if (!l || l === m) return m;
    for (const k of Object.keys(l)) if (!(k in m)) delete l[k];
    return Object.assign(l, m);
  });
  const { blocks: _b, ...rest } = merged;
  Object.assign(page, rest);
  page.blocks.splice(0, page.blocks.length, ...blocks);
  return JSON.stringify(page.blocks) !== before;
}

async function nbSavePage(page) {
  const path = NB_DIR + `pages/${page.id}.json`;
  for (let i = 0; i < 4; i++) {
    try {
      NBS.shas[page.id] = await privWrite(path, page, NBS.shas[page.id], "notebook: " + (page.title || page.id));
      await nbIndexPage(page);
      nbDropDraft(page);
      return;
    } catch (e) {
      if (!nbIsConflict(e)) throw e;
      const { data, sha } = await privRead(path);
      NBS.shas[page.id] = sha;
      const changed = nbAdopt(page, NB.mergePage(page, data));
      nbKeepDraft(page);
      // show the other device's changes, unless a note is being typed (it would close the editor)
      if (changed && NBV.page === page && !document.activeElement?.closest?.("#nbBlocks")) nbDrawBlocks(page);
    }
  }
  throw new Error("Could not save: the page keeps changing elsewhere");
}

// one save per page at a time; a save asked for meanwhile runs right after it
async function nbFlush(id, now) {
  const page = NBS.dirty.get(id); if (!page) return;
  if (NBS.inflight.has(id)) { NBS.again.add(id); return; }
  const wait = NBS.minGap - (Date.now() - (NBS.lastSave[id] || 0));
  if (wait > 0 && !now) { clearTimeout(NBS.timers[id]); NBS.timers[id] = setTimeout(() => nbFlush(id), wait); return; }
  clearTimeout(NBS.timers[id]);
  NBS.dirty.delete(id); NBS.inflight.add(id); NBS.lastSave[id] = Date.now();
  nbSetStatus("Saving…");
  try { await nbSavePage(page); NBS.retryN = 0; if (!NBS.dirty.size && !NBS.again.size) nbSetStatus("Saved"); }
  catch (e) {
    if (!NBS.dirty.has(id)) NBS.dirty.set(id, page);
    nbSetStatus(e.retry ? "Busy — will save" : nbIsNetErr(e) ? "Offline — will save" : "Not saved: " + e.message + " (will retry)");
    nbRetryLater(e);
  } finally { NBS.inflight.delete(id); }
  if (NBS.again.delete(id)) nbFlush(id, now);
}
const nbFlushAll = (now) => { for (const id of [...NBS.dirty.keys()]) nbFlush(id, now); };

// anything not saved is tried again by itself: 5 s, 15 s, then every minute (wifi that is "connected" but dead,
// GitHub rate limits), without waiting for an online event or more typing
function nbRetryLater(e) {
  if (NBS.retryT) return;
  const ms = Math.max(NBS.retryMs[Math.min(NBS.retryN, NBS.retryMs.length - 1)], (e && e.wait) || 0);
  NBS.retryN++;
  NBS.retryT = setTimeout(() => { NBS.retryT = null; nbFlushAll(true); nbRetryPending(); }, ms);
}

function nbScheduleSave(page, delay = 1500) {
  page.updated = Date.now();
  nbKeepDraft(page);
  NBS.dirty.set(page.id, page);
  nbSetStatus(navigator.onLine ? "Saving…" : "Offline — will save");
  clearTimeout(NBS.timers[page.id]);
  NBS.timers[page.id] = setTimeout(() => nbFlush(page.id), delay);
}

/* ---- binary files ---- */
function nbB64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(blob); });
}
async function privPutFile(path, blob, message) {
  const url = `https://api.github.com/repos/${await repoFor(path)}/contents/private/${path}`;
  const head = await fetch(url, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
  const sha = head.ok ? (await head.json()).sha : null;
  const r = await fetch(url, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
    body: JSON.stringify({ message: message || "notebook: file", content: await nbB64(blob), ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw await ghErr(r, "Upload failed (" + r.status + ")");
  return (await r.json()).content.sha;
}
// upload with a few waits on rate limits and network drops (long slide decks make many commits in a row)
async function nbPutRetry(path, blob, message) {
  for (let a = 0; ; a++) {
    try { return await privPutFile(path, blob, message); }
    catch (e) {
      if (!(e.retry || nbIsNetErr(e)) || a >= 6) throw e;
      await new Promise((r) => setTimeout(r, Math.max(NBS.retryMs[Math.min(a, NBS.retryMs.length - 1)], e.wait || 0)));
    }
  }
}
async function privBlobUrl(path) {
  if (NBS.blobs.has(path)) return NBS.blobs.get(path);
  const p = (async () => {
    let st = 0;
    for (const repo of await readRepos(path)) {
      const r = await fetch(`https://api.github.com/repos/${repo}/contents/private/${path}`, { cache: "no-store", headers: { ...ghHeaders(ADMIN.token), Accept: "application/vnd.github.raw+json" } });
      if (r.ok) return URL.createObjectURL(await r.blob());
      st = r.status; if (r.status !== 404) break;
    }
    throw new Error(path + " " + st);
  })();
  NBS.blobs.set(path, p); p.catch(() => NBS.blobs.delete(path));
  return p;
}

/* ---- images that could not be uploaded yet wait in IndexedDB ---- */
function nbDb() {
  return new Promise((res, rej) => { const r = indexedDB.open("ar-nb", 1); r.onupgradeneeded = () => r.result.createObjectStore("pending"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
async function nbIdb(mode, fn) {
  const db = await nbDb();
  return new Promise((res, rej) => { const tx = db.transaction("pending", mode), st = tx.objectStore("pending"); const out = fn(st); tx.oncomplete = () => res(out.result ?? out); tx.onerror = () => rej(tx.error); });
}
let NB_PENDING = 0;
async function nbRefreshPending() { try { NB_PENDING = await nbIdb("readonly", (st) => st.count()); } catch { NB_PENDING = 0; } return NB_PENDING; }
function nbPendingCount() { return NB_PENDING; }
async function nbUploadImage(path, blob) {
  NBS.blobs.set(path, Promise.resolve(URL.createObjectURL(blob))); // show it straight away
  try { await privPutFile(path, blob, "notebook: image"); }
  catch (e) { await nbIdb("readwrite", (st) => st.put(blob, path)); await nbRefreshPending(); }
}
let nbRetrying = false;
async function nbRetryPending() {
  if (!ADMIN || nbRetrying) return; nbRetrying = true;
  try {
    const keys = await nbIdb("readonly", (st) => st.getAllKeys());
    for (const k of keys || []) {
      const blob = await nbIdb("readonly", (st) => st.get(k));
      try { await privPutFile(k, blob, "notebook: image"); await nbIdb("readwrite", (st) => st.delete(k)); } catch {}
    }
  } finally { nbRetrying = false; await nbRefreshPending(); }
}

window.addEventListener("online", () => { nbFlushAll(true); nbRetryPending(); });
// leaving the page, switching app or tab: save now rather than after the typing pause
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") nbFlushAll(true); else if (NBS.dirty.size) nbFlushAll(true); });
window.addEventListener("pagehide", () => nbFlushAll(true));
window.addEventListener("focus", () => { if (NBS.dirty.size) nbFlushAll(true); });
if (typeof ADMIN !== "undefined" && ADMIN) { nbRefreshPending().then((n) => n && nbRetryPending()); }

/* ================================================================ UI */
const NBV = { page: null, q: {}, el: null, editing: null };
const nbToday = () => new Date().toISOString().slice(0, 10);
const nbE = (s) => NB.esc(s);
const nbHash = (o) => ({ ...o, app: NBV.q.app || "" });
function nbMdHTML(md) { return md && md.trim() ? NB.linkArxiv(NB.renderMd(md)) : '<span class="nb-empty">Tap to write a note…</span>'; }
function nbDriveId(url) { const m = String(url || "").match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/); return m && m[1]; }
const NB_ICON = {
  up: '<svg viewBox="0 0 24 24"><path d="m6 14 6-6 6 6"/></svg>', down: '<svg viewBox="0 0 24 24"><path d="m6 10 6 6 6-6"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/></svg>',
};

const nbPlural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
function nbItemHTML(e, extra) {
  return `<a class="nb-item" data-id="${nbE(e.id)}" href="#notebook?${new URLSearchParams(nbHash({ p: e.id })).toString().replace(/&app=$/, "")}">
    <b>${nbE(e.title || "Untitled")}</b><span class="nb-meta">${nbE(e.date)}${(e.labels || []).length ? " · " + e.labels.map(nbE).join(", ") : ""}${extra ? " · " + extra : ""}</span>
    ${e.snippet ? `<span class="nb-snip">${nbE(e.snippet)}</span>` : ""}</a>`;
}

async function renderNotebook(q, el) {
  NBV.q = q; NBV.el = el;
  const inApp = q.app === "1" || (() => { try { return sessionStorage.getItem("ar-app") === "1"; } catch { return false; } })();
  if (q.app === "1") try { sessionStorage.setItem("ar-app", "1"); } catch {}
  document.documentElement.classList.toggle("app-mode", inApp);
  if (inApp) NBV.q = q = { ...q, app: "1" };
  if (inApp) delete document.documentElement.dataset.palette; // the Android app has fixed colours
  if (q.p) return nbRenderPage(q.p, el);
  if (q.trash) return nbRenderTrash(el);
  el.innerHTML = `<header class="nb-head"><h1 class="h-page">Notebook</h1><div class="nb-head-act">
      <a class="btn ghost" data-nb="trash" href="#notebook?${new URLSearchParams(nbHash({ trash: "1" })).toString().replace(/&app=$/, "")}">Trash</a>
      <button class="btn accent" data-nb="new">+ New page</button></div></header>
    <input class="input nb-search" id="nbSearch" type="search" placeholder="Search your notes" value="${nbE(q.s || "")}">
    <div id="nbList" class="nb-list"><p class="muted">Loading…</p></div>`;
  const draw = () => {
    const s = $("#nbSearch", el).value.trim(), live = nbLive();
    let html;
    if (s) { // search every page, and say which page a subpage belongs to
      const hits = NB.searchIndex(live, s);
      html = hits.map((e) => nbItemHTML(e, e.parent && live.some((x) => x.id === e.parent) ? "in " + nbE(nbTitleOf(e.parent)) : "")).join("");
    } else { // top-level pages; their subpages are listed inside them
      html = NB.childrenOf(live, "").map((e) => { const n = NB.childrenOf(live, e.id).length; return nbItemHTML(e, n ? nbPlural(n, "subpage") : ""); }).join("");
    }
    $("#nbList", el).innerHTML = html || (live.length ? '<p class="muted">No pages match.</p>' : '<p class="muted">No pages yet. Start one for a talk, a conference or an idea.</p>');
    const t = $('[data-nb="trash"]', el), nt = (NBS.index || []).filter((e) => e.trashed).length; t.textContent = nt ? `Trash (${nt})` : "Trash";
  };
  $("#nbSearch", el).oninput = draw;
  $('[data-nb="new"]', el).onclick = () => nbNewPage("");
  try { await nbLoadIndex(); } catch (e) { $("#nbList", el).innerHTML = `<p class="muted">Could not load your notebook (${nbE(e.message)}).</p>`; return; }
  if (NBV.el === el && !NBV.q.p && !NBV.q.trash) draw();
}

function nbNewPage(parent) {
  const page = { id: NB.newId("pg"), ...(parent ? { parent } : {}), title: "", date: nbToday(), labels: [], blocks: [], updated: Date.now() };
  NBV.page = page; NBS.open.set(page.id, page); nbScheduleSave(page, 0);
  go("notebook", nbHash({ p: page.id }));
}

/* ---- trash: deleted pages stay here (files kept) until restored or deleted forever ---- */
async function nbRenderTrash(el) {
  el.innerHTML = `<div class="nb-top"><nav class="nb-path"><a href="#notebook${NBV.q.app ? "?app=1" : ""}">Notebook</a></nav></div>
    <h1 class="h-page">Trash</h1><p class="muted nb-trash-hint">Deleted pages wait here with their subpages. Restore one, or delete it forever.</p>
    <div class="nb-list nb-trash"><p class="muted">Loading…</p></div>`;
  try { await nbLoadIndex(); } catch (e) { $(".nb-trash", el).innerHTML = `<p class="muted">Could not load the trash (${nbE(e.message)}).</p>`; return; }
  const draw = () => {
    const all = NBS.index || [], tr = all.filter((e) => e.trashed), ids = new Set(tr.map((e) => e.id));
    const tops = tr.filter((e) => !ids.has(e.parent)).sort((a, b) => b.trashed - a.trashed);
    $(".nb-trash", el).innerHTML = tops.length ? tops.map((e) => {
      const n = NB.descendants(tr, e.id).length;
      return `<div class="nb-trash-row">${nbItemHTML(e, (n ? nbPlural(n, "subpage") + " · " : "") + "deleted " + new Date(e.trashed).toISOString().slice(0, 10))}
        <div class="nb-trash-act"><button class="btn" data-restore="${nbE(e.id)}">Restore</button><button class="btn ghost" data-purge="${nbE(e.id)}">Delete forever</button></div></div>`;
    }).join("") : '<p class="muted">Trash is empty.</p>';
    el.querySelectorAll("[data-restore]").forEach((b) => (b.onclick = async () => {
      const id = b.dataset.restore, set = new Set([id, ...NB.descendants(NBS.index.filter((e) => e.trashed), id).map((e) => e.id)]);
      b.disabled = true;
      try { await nbIndexEdit((pages) => pages.map((e) => { if (set.has(e.id)) delete e.trashed; return e; }), "notebook: restore"); toast("Restored"); draw(); }
      catch (err) { b.disabled = false; toast("Could not restore: " + err.message); }
    }));
    el.querySelectorAll("[data-purge]").forEach((b) => (b.onclick = async () => {
      const id = b.dataset.purge, sub = NB.descendants(NBS.index.filter((e) => e.trashed), id).map((e) => e.id);
      if (!confirm(`Delete "${nbTitleOf(id)}"${sub.length ? " and its " + nbPlural(sub.length, "subpage") : ""} forever? Its notes, photos and slides are removed.`)) return;
      b.disabled = true;
      try { await nbPurge([id, ...sub]); draw(); }
      catch (err) { b.disabled = false; toast("Could not delete: " + err.message); }
    }));
  };
  draw();
}

// delete pages for good: out of the index first, then their files (best effort; leftovers are harmless)
async function nbPurge(ids) {
  const set = new Set(ids);
  await nbIndexEdit((pages) => pages.filter((e) => !set.has(e.id)), "notebook: delete forever");
  for (const id of ids) {
    let page = null, sha = null;
    try { ({ data: page, sha } = await privRead(NB_DIR + `pages/${id}.json`)); } catch {}
    const files = sha ? [{ path: `private/${NB_DIR}pages/${id}.json`, sha }] : [];
    files.push(...await nbListDir(`${NB_DIR}img/${id}`));
    for (const b of (page && page.blocks) || []) if (b.type === "deck" && b.deck) files.push(...await nbListDir(`${NB_DIR}decks/${b.deck}`));
    for (const f of files) await nbDeleteFile(f.path, f.sha, f.repo).catch(() => {});
    try { localStorage.removeItem(nbDraftKey(id)); } catch {}
    NBS.open.delete(id);
  }
}
// files of a folder in every repo that may hold it (slides repo and library)
async function nbListDir(path) {
  const out = [];
  for (const repo of await readRepos(path)) try {
    const r = await fetch(`https://api.github.com/repos/${repo}/contents/private/${path}`, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
    const d = r.ok ? await r.json() : []; if (Array.isArray(d)) out.push(...d.filter((f) => f.type === "file").map((f) => ({ path: f.path, sha: f.sha, repo })));
  } catch {}
  return out;
}
async function nbDeleteFile(path, sha, repo = PRIV_REPO) {
  const r = await fetch(`https://api.github.com/repos/${repo}/contents/${path}`, { method: "DELETE", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
    body: JSON.stringify({ message: "notebook: delete forever", sha }) });
  if (!r.ok) throw await ghErr(r, "Could not delete (" + r.status + ")");
}

async function nbRenderPage(id, el) {
  let page = NBV.page && NBV.page.id === id ? NBV.page : null;
  if (!page) { el.innerHTML = '<p class="muted">Loading…</p>'; try { page = await nbLoadPage(id); } catch (e) { el.innerHTML = `<p class="muted">Could not load this page (${nbE(e.message)}).</p>`; return; } }
  if (!page) { el.innerHTML = '<p class="muted">This page does not exist any more.</p>'; return; }
  NBV.page = page; NBS.open.set(page.id, page);
  if (!NBS.index) { try { await nbLoadIndex(); } catch {} }
  if (NBV.el !== el || NBV.page !== page) return; // went elsewhere meanwhile
  const link = (q) => "#notebook?" + new URLSearchParams(nbHash(q)).toString().replace(/&?app=$/, "");
  const live = nbLive(), up = page.parent ? [...NB.pathTo(live, page.parent).map((e) => e.id), page.parent] : [];
  const trashed = (NBS.index || []).some((e) => e.id === page.id && e.trashed);
  el.innerHTML = `<div class="nb-top"><nav class="nb-path"><a href="#notebook${NBV.q.app ? "?app=1" : ""}">Notebook</a>${up.map((id) => ` <span>›</span> <a href="${link({ p: id })}">${nbE(nbTitleOf(id))}</a>`).join("")}</nav><span id="nbStatus" class="nb-status">${nbE(NBS.status)}</span></div>
    ${trashed ? '<p class="nb-in-trash">This page is in the trash. <a href="' + link({ trash: "1" }) + '">Open the trash</a> to restore it.</p>' : ""}
    <textarea id="nbTitle" class="nb-title" rows="1" placeholder="Title (talk, conference or idea)">${nbE(page.title)}</textarea>
    <div class="nb-meta-row"><input id="nbDate" class="input" type="date" value="${nbE(page.date)}"><input id="nbLabels" class="input" placeholder="Labels, comma separated" value="${nbE((page.labels || []).join(", "))}"></div>
    <div class="nb-subs">${NB.childrenOf(live, page.id).map((e) => `<a class="nb-sub" data-id="${nbE(e.id)}" href="${link({ p: e.id })}">${nbE(e.title || "Untitled")}<span class="nb-meta">${nbE(e.date)}</span></a>`).join("")}
      <button class="btn ghost nb-addsub" data-nb="add-sub">+ Subpage</button></div>
    <div id="nbBlocks"></div>
    <div class="nb-add">
      <button class="btn" data-nb="add-text">+ Text</button>
      <button class="btn" data-nb="add-deck">+ Slides (link or file)</button>
      <label class="btn">+ Photo or screenshot<input id="nbPhoto" type="file" accept="image/*" hidden></label>
      <button class="btn" data-nb="add-link">+ Link</button>
      <button class="btn ghost nb-delpage" data-nb="del-page">Delete page</button>
    </div>`;
  const touch = () => nbScheduleSave(page);
  const fit = (t) => { t.style.height = "auto"; t.style.height = t.scrollHeight + "px"; };
  $("#nbTitle", el).oninput = (e) => { page.title = e.target.value.replace(/\n/g, " "); fit(e.target); touch(); };
  $("#nbTitle", el).onkeydown = (e) => { if (e.key === "Enter") e.preventDefault(); };
  requestAnimationFrame(() => fit($("#nbTitle", el)));
  $("#nbDate", el).onchange = (e) => { page.date = e.target.value; touch(); };
  $("#nbLabels", el).oninput = (e) => { page.labels = e.target.value.split(",").map((s) => s.trim()).filter(Boolean); touch(); };
  $('[data-nb="add-text"]', el).onclick = () => nbAddBlock(page, { type: "text", md: "" }, true);
  $('[data-nb="add-link"]', el).onclick = () => nbAddBlock(page, { type: "slide", img: null, url: "", note: "" }, "link");
  $('[data-nb="add-deck"]', el).onclick = () => (window.nbStartDeck ? nbStartDeck(page) : toast("Slide decks are coming soon"));
  $("#nbPhoto", el).onchange = (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) nbAddImage(page, f); };
  $('[data-nb="add-sub"]', el).onclick = () => { if (NBS.dirty.has(page.id)) nbFlush(page.id, true); nbNewPage(page.id); };
  $('[data-nb="del-page"]', el).onclick = async () => {
    const sub = NB.descendants(nbLive(), page.id);
    if (!confirm(sub.length ? `Move this page and its ${nbPlural(sub.length, "subpage")} to the trash?` : "Move this page to the trash?")) return;
    try {
      if (NBS.dirty.has(page.id)) await nbFlush(page.id, true); // keep the last typing in the backup
      const now = Date.now(), set = new Set([page.id, ...sub.map((e) => e.id)]);
      await nbIndexEdit((pages) => {
        if (!pages.some((e) => e.id === page.id)) pages.push(NB.pageEntry(page));
        return pages.map((e) => (set.has(e.id) && !e.trashed ? { ...e, trashed: now } : e));
      }, "notebook: move to trash");
      toast("Moved to the trash"); NBV.page = null;
      go("notebook", nbHash(page.parent && nbLive().some((e) => e.id === page.parent) ? { p: page.parent } : {}));
    } catch (err) { toast("Could not delete: " + err.message); }
  };
  nbDrawBlocks(page);
}

function nbBlockCtl(i, n) {
  return `<div class="nb-ctl">${i > 0 ? `<button class="icon-btn" data-mv="-1" aria-label="Move up">${NB_ICON.up}</button>` : ""}${i < n - 1 ? `<button class="icon-btn" data-mv="1" aria-label="Move down">${NB_ICON.down}</button>` : ""}<button class="icon-btn" data-rm aria-label="Delete">${NB_ICON.del}</button></div>`;
}
function nbNoteHTML(md, key) {
  return `<div class="nb-note" data-key="${key}"><div class="nb-md">${nbMdHTML(md)}</div><div class="nb-edit" hidden>
    <div class="nb-tools"><button data-ins="bold" title="Bold"><b>B</b></button><button data-ins="list" title="List">• List</button><button data-ins="eq" title="Equation">$x$</button></div>
    <textarea rows="4" placeholder="Write… ($…$ for equations, arXiv numbers become links)">${nbE(md || "")}</textarea></div></div>`;
}
function nbLinkCard(url) {
  let host = ""; try { host = new URL(url).hostname.replace(/^www\./, ""); } catch {}
  return `<a class="nb-linkcard" href="${nbE(url)}" target="_blank" rel="noopener"><span class="nb-host">${nbE(host || "Link")}</span><span class="nb-url">${nbE(url)}</span><span class="nb-open">Open</span></a>`;
}
function nbBlockHTML(b, i, n) {
  if (b.type === "text") return `<div class="nb-block nb-text" data-bid="${b.id}">${nbBlockCtl(i, n)}${nbNoteHTML(b.md, "md")}</div>`;
  if (b.type === "slide") {
    let left;
    if (b.img) left = `<img alt="Slide" data-src="${nbE(b.img)}">`;
    else if (nbDriveId(b.url)) left = `<iframe src="https://drive.google.com/file/d/${nbDriveId(b.url)}/preview" allow="autoplay" loading="lazy"></iframe>`;
    else if (b.url) left = nbLinkCard(b.url);
    else left = `<input class="input nb-link-in" placeholder="Paste a link (Drive, Indico, any page) and press Enter">`;
    return `<div class="nb-block nb-slide" data-bid="${b.id}">${nbBlockCtl(i, n)}<div class="nb-split"><div class="nb-left">${left}</div>${nbNoteHTML(b.note, "note")}</div></div>`;
  }
  return window.nbDeckHTML ? nbDeckHTML(b, i, n) : "";
}

function nbDrawBlocks(page) {
  const box = $("#nbBlocks", NBV.el); if (!box) return;
  const n = page.blocks.length;
  box.innerHTML = page.blocks.map((b, i) => nbBlockHTML(b, i, n)).join("");
  box.querySelectorAll(".nb-block").forEach((el) => nbWireBlock(page, el));
  typeset(box);
}

function nbWireBlock(page, el) {
  const b = page.blocks.find((x) => x.id === el.dataset.bid); if (!b) return;
  el.querySelectorAll("[data-mv]").forEach((btn) => (btn.onclick = () => {
    const i = page.blocks.indexOf(b), j = i + +btn.dataset.mv; if (i < 0 || !page.blocks[j]) return;
    [page.blocks[i], page.blocks[j]] = [page.blocks[j], page.blocks[i]]; b.t = Date.now(); nbScheduleSave(page); nbDrawBlocks(page); }));
  const rm = el.querySelector("[data-rm]"); if (rm) rm.onclick = () => {
    if (!confirm("Delete this block?")) return;
    const i = page.blocks.indexOf(b); if (i < 0) return;
    page.blocks.splice(i, 1); page.removed = { ...(page.removed || {}), [b.id]: Date.now() };
    nbScheduleSave(page); nbDrawBlocks(page); };
  el.querySelectorAll(".nb-note").forEach((n) => nbWireNote(page, b, n));
  const img = el.querySelector("img[data-src]");
  if (img) privBlobUrl(img.dataset.src).then((u) => { img.src = u; }).catch(() => { img.alt = "Image not available offline"; });
  const li = el.querySelector(".nb-link-in");
  if (li) li.onkeydown = (e) => { if (e.key !== "Enter") return; const u = li.value.trim(); if (!/^https?:\/\//.test(u)) return toast("Paste a full link starting with https://"); b.url = u; b.t = Date.now(); nbScheduleSave(page); nbDrawBlocks(page); };
  if (window.nbWireDeck && b.type === "deck") nbWireDeck(page, b, el);
}

// a note: rendered view; tap to edit; edits saved as you type
function nbWireNote(page, b, n, get, set) {
  const key = n.dataset.key;
  get = get || (() => b[key] || "");
  set = set || ((v) => { b[key] = v; });
  const view = n.querySelector(".nb-md"), edit = n.querySelector(".nb-edit"), ta = n.querySelector("textarea");
  const open = () => { view.hidden = true; edit.hidden = false; ta.focus(); };
  const close = () => { edit.hidden = true; view.hidden = false; view.innerHTML = nbMdHTML(get()); typeset(view); };
  view.onclick = (e) => { if (!e.target.closest("a")) open(); };
  ta.oninput = () => { set(ta.value); b.t = Date.now(); nbScheduleSave(page); };
  ta.onblur = () => setTimeout(() => { if (document.activeElement !== ta) close(); }, 120);
  n.querySelectorAll("[data-ins]").forEach((btn) => {
    btn.onmousedown = (e) => e.preventDefault();
    btn.onclick = () => {
      const [s, e2] = [ta.selectionStart, ta.selectionEnd], sel = ta.value.slice(s, e2);
      const ins = { bold: `**${sel || "bold"}**`, list: `\n- ${sel}`, eq: `$${sel || "x"}$` }[btn.dataset.ins];
      ta.setRangeText(ins, s, e2, "end"); ta.dispatchEvent(new Event("input")); ta.focus();
    };
  });
  n.open = open;
}

function nbAddBlock(page, b, focus) {
  b.id = NB.newId("b"); b.t = Date.now();
  page.blocks.push(b); nbScheduleSave(page); nbDrawBlocks(page);
  const el = NBV.el.querySelector(`.nb-block[data-bid="${b.id}"]`);
  if (focus === true) el?.querySelector(".nb-note")?.open?.();
  if (focus === "link") el?.querySelector(".nb-link-in")?.focus();
  el?.scrollIntoView({ behavior: "smooth", block: "center" });
  return b;
}

async function nbPrepImage(file, max = 1600) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob((bl) => res(bl), "image/webp", 0.82));
}
async function nbAddImage(page, file) {
  const b = { type: "slide", url: null, note: "" };
  b.id = NB.newId("b");
  const path = NB_DIR + `img/${page.id}/${b.id}.webp`;
  let blob;
  try { blob = await nbPrepImage(file); } catch { return toast("This image could not be read. Try a PNG or JPEG."); }
  b.img = path; b.t = Date.now();
  NBS.blobs.set(path, Promise.resolve(URL.createObjectURL(blob)));
  page.blocks.push(b); nbScheduleSave(page); nbDrawBlocks(page);
  nbUploadImage(path, blob);
}

document.addEventListener("paste", (e) => {
  if (!NBV.page || !NBV.q.p || parseHash().tab !== "notebook") return;
  const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith("image/"));
  if (!f) return;
  e.preventDefault(); nbAddImage(NBV.page, f);
});
window.addEventListener("hashchange", () => { if (parseHash().tab !== "notebook" || !parseHash().q.p) NBV.page = null; });

/* ================================================================ slide decks */
NBS.metas = {}; NBS.pollMs = 10000; NBS.polls = {};
const NB_MAX_SOURCE = 25 * 1024 * 1024;
const nbPageFile = (k) => `p${String(k).padStart(3, "0")}.webp`;
const nbDeckPath = (deck, f) => NB_DIR + `decks/${deck}/${f}`;
const NB_PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/";
let nbPdfjs = null;
function nbLoadPdfjs() {
  if (!nbPdfjs) nbPdfjs = new Promise((res, rej) => {
    const s = document.createElement("script"); s.src = NB_PDFJS + "pdf.min.js";
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = NB_PDFJS + "pdf.worker.min.js"; res(window.pdfjsLib); };
    s.onerror = () => { nbPdfjs = null; rej(new Error("Could not load the PDF reader")); };
    document.head.appendChild(s);
  });
  return nbPdfjs;
}

function nbStartDeck(page) { nbAddBlock(page, { type: "deck", deck: NB.newId("dk"), note: "", notes: {}, hide: false }); }

async function nbDeckMeta(deck, fresh) {
  if (!fresh && NBS.metas[deck]) return NBS.metas[deck];
  const { data } = await privRead(nbDeckPath(deck, "meta.json"));
  NBS.metas[deck] = data || null; return NBS.metas[deck];
}
async function nbWriteMeta(deck, meta) {
  let sha = null, repo = null; try { ({ sha, repo } = await privRead(nbDeckPath(deck, "meta.json"))); } catch {}
  await privWrite(nbDeckPath(deck, "meta.json"), meta, sha, "notebook: deck " + deck, repo);
  NBS.metas[deck] = meta;
}

function nbChooserHTML(failed, source) {
  return `<div class="nb-deck-choose">
    ${failed ? "" : '<input class="input nb-deck-link" placeholder="Paste an Indico, Drive or PDF link and press Enter"><button class="btn nb-deck-save-link" data-u="">Just save the link</button>'}
    ${failed && /^https?:/.test(source || "") ? `<button class="btn nb-deck-save-link" data-u="${nbE(source)}">Keep just the link</button>` : ""}
    <label class="btn ${failed ? "accent" : ""}">${failed ? "Upload the PDF instead" : "Upload a PDF or PowerPoint"}<input class="nb-deck-file" type="file" accept=".pdf,.ppt,.pptx,.key,application/pdf" hidden></label></div>`;
}
function nbDeckHTML(b, i, n) {
  return `<div class="nb-block nb-deck" data-bid="${b.id}" data-deck="${nbE(b.deck)}">${nbBlockCtl(i, n)}<div class="nb-deck-body"><p class="muted">Loading slides…</p></div></div>`;
}

async function nbWireDeck(page, b, el) {
  const body = el.querySelector(".nb-deck-body");
  let meta = null;
  try { meta = await nbDeckMeta(b.deck); } catch {}
  nbDrawDeck(page, b, el, body, meta);
}

function nbDrawDeck(page, b, el, body, meta) {
  clearTimeout(NBS.polls[b.deck]);
  // a deck added or fetched in this visit opens when ready; decks already there start folded as a stack
  if (!meta || meta.status !== "ready") NBS.unfold[b.id] = true;
  if (!meta) { body.innerHTML = `<p class="nb-deck-hint">Add the talk's slides. Each slide gets its own note beside it.</p>${nbChooserHTML(false)}`; }
  else if (meta.status === "queued" || meta.status === "uploading") {
    body.innerHTML = `<p class="nb-deck-wait">${meta.status === "uploading" ? "Uploading slides…" : "Fetching the slides. This takes about a minute; you can keep writing."}</p><p class="nb-progress"></p>`;
    if (meta.status === "queued") {
      const t0 = meta.queued || Date.now();
      const poll = async () => {
        if (!document.body.contains(el)) return;
        if (Date.now() - t0 > 10 * 60 * 1000) { body.querySelector(".nb-deck-wait").textContent = "Still fetching. Check back later."; return; }
        let m = null; try { m = await nbDeckMeta(b.deck, true); } catch {}
        if (m && m.status !== "queued") nbDrawDeck(page, b, el, body, m); else NBS.polls[b.deck] = setTimeout(poll, NBS.pollMs);
      };
      NBS.polls[b.deck] = setTimeout(poll, NBS.pollMs);
    }
  } else if (meta.status === "failed") {
    body.innerHTML = `<p class="nb-deck-fail">${nbE(meta.reason || "The slides could not be fetched.")}</p>${nbChooserHTML(true, meta.source)}`;
  } else {
    b.gone = b.gone || {};
    const isGone = (k) => !!(b.gone[k] && b.gone[k].on);
    if (!NBS.unfold[b.id]) return nbDrawStack(page, b, el, body, meta, isGone);
    const nGone = Array.from({ length: meta.pages || 0 }, (_, k) => k + 1).filter(isGone).length;
    const showGone = !!NBS.showGone[b.id] && nGone > 0;
    const rows = Array.from({ length: meta.pages || 0 }, (_, k) => k + 1).map((k) => {
      const has = !!(b.notes[k] && b.notes[k].md && b.notes[k].md.trim()), gone = isGone(k);
      const hide = gone ? !showGone : b.hide && !has;
      const btn = gone ? `<button class="nb-slide-back" type="button">Restore slide ${k}</button>` : `<button class="nb-slide-rm" type="button" aria-label="Remove slide ${k}" title="Remove this slide">✕</button>`;
      return `<div class="slide-row${gone ? " gone" : ""}" data-k="${k}" ${hide ? "hidden" : ""}><div class="nb-left"><img alt="Slide ${k}" data-src="${nbDeckPath(b.deck, nbPageFile(k))}" loading="lazy"><span class="nb-num">${k}</span>${btn}</div>${nbNoteHTML(b.notes[k]?.md || "", "n" + k)}</div>`;
    }).join("");
    const goneCtl = nGone ? ` · ${nGone} removed <button class="nb-show-gone linkish" type="button">${showGone ? "hide them" : "show to restore"}</button>` : "";
    body.innerHTML = `<div class="nb-deck-head"><b>${nbE(meta.title || "Slides")}</b><span class="nb-meta">${meta.pages - nGone} slides${goneCtl}${/^https?:/.test(meta.source || "") ? ` · <a href="${nbE(meta.source)}" target="_blank" rel="noopener">source</a>` : ""}</span>
      <label class="nb-hide-l"><input type="checkbox" class="nb-hide" ${b.hide ? "checked" : ""}> Hide slides without notes</label><button class="btn ghost nb-fold" type="button">Fold</button></div>
      ${nbNoteHTML(b.note, "note")}<div class="slide-rows">${rows}</div>`;
    body.querySelector(".nb-hide").onchange = (e) => { b.hide = e.target.checked; b.t = Date.now(); nbScheduleSave(page); nbDrawDeck(page, b, el, body, meta); };
    body.querySelector(".nb-fold").onclick = () => { NBS.unfold[b.id] = false; nbDrawDeck(page, b, el, body, meta); el.scrollIntoView({ block: "nearest" }); };
    const sg = body.querySelector(".nb-show-gone");
    if (sg) sg.onclick = () => { NBS.showGone[b.id] = !showGone; nbDrawDeck(page, b, el, body, meta); };
    // removing a slide only hides it (the image stays in the repo), so it can be brought back
    const setGone = (k, on) => { b.gone[k] = { on, t: Date.now() }; b.t = Date.now(); nbScheduleSave(page); nbDrawDeck(page, b, el, body, meta); };
    body.querySelectorAll(".slide-rows > .slide-row").forEach((row) => {
      const k = row.dataset.k, img = row.querySelector("img");
      const rm = row.querySelector(".nb-slide-rm"), back = row.querySelector(".nb-slide-back");
      if (rm) rm.onclick = () => { const md = b.notes[k]?.md || ""; if (md.trim() && !confirm(`Slide ${k} has a note. Remove the slide and its note? You can restore it later.`)) return; setGone(k, true); };
      if (back) back.onclick = () => setGone(k, false);
      if (row.hidden && row.classList.contains("gone")) return;
      const io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting)) { io.disconnect(); privBlobUrl(img.dataset.src).then((u) => (img.src = u)).catch(() => (img.alt = "Slide not available")); } }, { rootMargin: "600px" });
      io.observe(row);
      img.onclick = () => nbViewer(b, meta, +k);
      nbWireNote(page, b, row.querySelector(".nb-note"), () => b.notes[k]?.md || "", (v) => { b.notes[k] = { md: v, t: Date.now() }; });
    });
    nbWireNote(page, b, body.querySelector(":scope > .nb-note"));
    typeset(body);
  }
  const li = body.querySelector(".nb-deck-link");
  if (li) li.onkeydown = (e) => { if (e.key === "Enter") { const u = li.value.trim(); if (!/^https?:\/\//.test(u)) return toast("Paste a full link starting with https://"); nbDeckFromLink(page, b, el, body, u); } };
  // keep only the link (opens in the browser), without fetching the slides
  body.querySelectorAll(".nb-deck-save-link").forEach((btn) => (btn.onclick = () => {
    const u = btn.dataset.u || (li ? li.value.trim() : "");
    if (!/^https?:\/\//.test(u)) return toast("Paste a full link starting with https://");
    clearTimeout(NBS.polls[b.deck]);
    for (const k of ["deck", "notes", "hide"]) delete b[k];
    Object.assign(b, { type: "slide", img: null, url: u, note: b.note || "" }); b.t = Date.now();
    nbScheduleSave(page); nbDrawBlocks(page);
  }));
  const fi = body.querySelector(".nb-deck-file");
  if (fi) fi.onchange = () => { const f = fi.files[0]; fi.value = ""; if (f) nbDeckFromFile(page, b, el, body, f); };
}

async function nbDeckFromLink(page, b, el, body, url) {
  try {
    const meta = { source: url, title: decodeURIComponent(url.split("?")[0].split("/").filter(Boolean).pop() || "Slides"), status: "queued", queued: Date.now() };
    await nbWriteMeta(b.deck, meta);
    await privWrite(NB_DIR + `queue/${b.deck}.json`, { deck: b.deck, url }, null, "notebook: fetch slides");
    b.t = Date.now(); nbScheduleSave(page);
    nbDrawDeck(page, b, el, body, meta);
  } catch (e) { toast("Could not queue the slides: " + e.message); }
}

async function nbDeckFromFile(page, b, el, body, file) {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const title = file.name.replace(/\.[^.]+$/, "");
  try {
    if (ext !== "pdf" && file.type !== "application/pdf") { // PowerPoint & co: converted by the workflow
      await privPutFile(NB_DIR + `queue/${b.deck}.${ext}`, file, "notebook: slides file");
      const meta = { source: "upload", title, status: "queued", queued: Date.now() };
      await nbWriteMeta(b.deck, meta);
      await privWrite(NB_DIR + `queue/${b.deck}.json`, { deck: b.deck, file: NB_DIR + `queue/${b.deck}.${ext}` }, null, "notebook: convert slides");
      b.t = Date.now(); nbScheduleSave(page); return nbDrawDeck(page, b, el, body, meta);
    }
    nbDrawDeck(page, b, el, body, { status: "uploading" });
    const prog = () => body.querySelector(".nb-progress") || { set textContent(v) {} };
    const lib = await nbLoadPdfjs();
    const pdf = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const n = pdf.numPages, canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    for (let k = 1; k <= n; k++) {
      prog().textContent = `Preparing slide ${k} of ${n}`;
      const pg = await pdf.getPage(k), v0 = pg.getViewport({ scale: 1 });
      const vp = pg.getViewport({ scale: Math.min(4, 1600 / Math.max(v0.width, v0.height)) });
      canvas.width = Math.round(vp.width); canvas.height = Math.round(vp.height);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      await pg.render({ canvasContext: ctx, viewport: vp }).promise;
      const blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.82));
      const path = nbDeckPath(b.deck, nbPageFile(k));
      NBS.blobs.set(path, Promise.resolve(URL.createObjectURL(blob)));
      await nbPutRetry(path, blob, "notebook: slide " + k);
      prog().textContent = `Uploaded ${k} of ${n}`;
    }
    if (file.size < NB_MAX_SOURCE) await nbPutRetry(nbDeckPath(b.deck, "source.pdf"), file, "notebook: slides pdf");
    const meta = { source: "upload", title, pages: n, status: "ready" };
    await nbWriteMeta(b.deck, meta);
    b.t = Date.now(); nbScheduleSave(page);
    nbDrawDeck(page, b, el, body, meta);
  } catch (e) {
    toast("Could not add the slides: " + e.message);
    nbDrawDeck(page, b, el, body, NBS.metas[b.deck] || null);
  }
}

// a folded deck: one card that looks like a pile of slides, with the first kept slide on top
function nbDrawStack(page, b, el, body, meta, isGone) {
  const ks = Array.from({ length: meta.pages || 0 }, (_, k) => k + 1).filter((k) => !isGone(k));
  const withNotes = ks.filter((k) => b.notes[k] && (b.notes[k].md || "").trim()).length;
  const first = ks[0];
  body.innerHTML = `<button class="nb-stack" type="button" aria-label="Open all slides of ${nbE(meta.title || "Slides")}">
    <span class="nb-pile">${first ? `<img alt="Slide ${first}">` : ""}</span>
    <span class="nb-stack-info"><b>${nbE(meta.title || "Slides")}</b><span class="nb-meta">${ks.length} slides${withNotes ? ` · ${withNotes} with notes` : ""}</span>
    ${b.note && b.note.trim() ? `<span class="nb-stack-note">${nbE(b.note.trim().slice(0, 160))}</span>` : ""}<span class="btn accent nb-stack-open">Open slides</span></span></button>`;
  if (first) privBlobUrl(nbDeckPath(b.deck, nbPageFile(first))).then((u) => { const im = body.querySelector(".nb-pile img"); if (im) im.src = u; }).catch(() => {});
  body.querySelector(".nb-stack").onclick = () => { NBS.unfold[b.id] = true; nbDrawDeck(page, b, el, body, meta); };
}

function nbViewer(b, meta, k) {
  const kept = Array.from({ length: meta.pages }, (_, i) => i + 1).filter((i) => !(b.gone && b.gone[i] && b.gone[i].on));
  const ov = document.createElement("div"); ov.className = "nb-viewer"; ov.tabIndex = -1;
  const show = async () => { ov.innerHTML = `<img alt="Slide ${k}"><div class="nb-viewer-bar"><button data-v="-1" aria-label="Previous">‹</button><span>${kept.indexOf(k) + 1 || k} / ${kept.length}</span><button data-v="1" aria-label="Next">›</button><button data-v="x" aria-label="Close">✕</button></div>`;
    ov.querySelector("img").src = await privBlobUrl(nbDeckPath(b.deck, nbPageFile(k))).catch(() => ""); };
  const step = (d) => { const i = kept.indexOf(k), j = Math.min(kept.length - 1, Math.max(0, (i < 0 ? 0 : i) + d)); if (kept.length) k = kept[j]; show(); };
  ov.onclick = (e) => { const v = e.target.dataset.v; if (v === "x" || e.target === ov) ov.remove(); else if (v) step(+v); };
  ov.onkeydown = (e) => { if (e.key === "Escape") ov.remove(); if (e.key === "ArrowRight") step(1); if (e.key === "ArrowLeft") step(-1); };
  document.body.appendChild(ov); show(); ov.focus();
}

/* ================================================================ papers mentioned in the notebook */
window.NB_PAPERS = null;
function nbBuildPaperMap() {
  const m = {};
  for (const e of nbLive()) for (const id of e.papers || []) if (!m[id]) m[id] = e.id;
  window.NB_PAPERS = m;
  return m;
}
async function nbPaperMap() {
  if (!ADMIN) return {};
  try { await nbLoadIndex(); } catch { return {}; }
  const m = nbBuildPaperMap();
  document.querySelectorAll(".p[data-id]").forEach((el) => { if (m[el.dataset.id]) rerender(el.dataset.id); });
  return m;
}
if (typeof ADMIN !== "undefined" && ADMIN) {
  // once the first page of papers is on screen
  const nbWait = () => (document.querySelector(".p[data-id]") ? nbPaperMap() : setTimeout(nbWait, 400));
  setTimeout(nbWait, 400);
}
