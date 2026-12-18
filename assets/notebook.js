/* Notebook (owner only): private pages of text and slides, stored in the private repo under private/notebook/.
   Uses privRead/privWrite/ghHeaders/ADMIN/PRIV_REPO from app.js and the pure helpers in notebook-core.js (NB). */

/* ================================================================ storage */
const NB_DIR = "notebook/";
const NBS = { status: "Saved", shas: {}, index: null, indexSha: null, timers: {}, dirty: new Map(), blobs: new Map() };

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

async function nbLoadPage(id) {
  const { data, sha } = await privRead(NB_DIR + `pages/${id}.json`);
  NBS.shas[id] = sha;
  const page = NB.pickDraft(data, nbDraft(id));
  if (!page) return null;
  if (page !== data) nbScheduleSave(page, 0); // a draft that never reached the server
  return page;
}

async function nbWriteIndexEntry(page) {
  const entry = NB.pageEntry(page);
  for (let i = 0; i < 4; i++) {
    if (!NBS.index || i > 0) await nbLoadIndex();
    const pages = NBS.index.filter((e) => e.id !== page.id);
    if (!page.deleted) pages.push(entry);
    pages.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.updated || 0) - (a.updated || 0));
    try { NBS.indexSha = await privWrite(NB_DIR + "index.json", { pages }, NBS.indexSha, "notebook: index"); NBS.index = pages; return; }
    catch (e) { if (!nbIsConflict(e)) throw e; }
  }
  throw new Error("Could not update the notebook index");
}

async function nbSavePage(page) {
  const path = NB_DIR + `pages/${page.id}.json`;
  let cur = page;
  for (let i = 0; i < 4; i++) {
    try {
      NBS.shas[page.id] = await privWrite(path, cur, NBS.shas[page.id], "notebook: " + (cur.title || cur.id));
      if (cur !== page) Object.assign(page, cur); // keep the caller's object in step with the merge
      await nbWriteIndexEntry(page);
      nbDropDraft(page);
      return;
    } catch (e) {
      if (!nbIsConflict(e)) throw e;
      const { data, sha } = await privRead(path);
      NBS.shas[page.id] = sha;
      cur = NB.mergePage(cur, data);
    }
  }
  throw new Error("Could not save: the page keeps changing elsewhere");
}

async function nbFlush(id) {
  const page = NBS.dirty.get(id); if (!page) return;
  NBS.dirty.delete(id);
  nbSetStatus("Saving…");
  try { await nbSavePage(page); if (!NBS.dirty.size) nbSetStatus("Saved"); }
  catch (e) {
    NBS.dirty.set(id, page);
    nbSetStatus(nbIsNetErr(e) ? "Offline — will save" : "Not saved: " + e.message);
  }
}

function nbScheduleSave(page, delay = 1500) {
  page.updated = Date.now();
  nbKeepDraft(page);
  NBS.dirty.set(page.id, page);
  nbSetStatus(navigator.onLine ? "Saving…" : "Offline — will save");
  clearTimeout(NBS.timers[page.id]);
  NBS.timers[page.id] = setTimeout(() => { if (navigator.onLine) nbFlush(page.id); }, delay);
}

/* ---- binary files ---- */
function nbB64(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = rej; r.readAsDataURL(blob); });
}
async function privPutFile(path, blob, message) {
  const url = `https://api.github.com/repos/${PRIV_REPO}/contents/private/${path}`;
  const head = await fetch(url, { cache: "no-store", headers: ghHeaders(ADMIN.token) });
  const sha = head.ok ? (await head.json()).sha : null;
  const r = await fetch(url, { method: "PUT", headers: { ...ghHeaders(ADMIN.token), "Content-Type": "application/json" },
    body: JSON.stringify({ message: message || "notebook: file", content: await nbB64(blob), ...(sha ? { sha } : {}) }) });
  if (!r.ok) throw Object.assign(new Error("Upload failed (" + r.status + ")"), { status: r.status });
  return (await r.json()).content.sha;
}
async function privBlobUrl(path) {
  if (NBS.blobs.has(path)) return NBS.blobs.get(path);
  const p = fetch(`https://api.github.com/repos/${PRIV_REPO}/contents/private/${path}`, { cache: "no-store", headers: { ...ghHeaders(ADMIN.token), Accept: "application/vnd.github.raw+json" } })
    .then((r) => { if (!r.ok) throw new Error(path + " " + r.status); return r.blob(); }).then((b) => URL.createObjectURL(b));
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

window.addEventListener("online", () => { for (const id of [...NBS.dirty.keys()]) nbFlush(id); nbRetryPending(); });
if (typeof ADMIN !== "undefined" && ADMIN) { nbRefreshPending().then((n) => n && nbRetryPending()); }
