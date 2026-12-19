/* Notebook core: pure functions shared by the page (window.NB) and the Node tests (module.exports). */
(function (root, factory) {
  const NB = factory();
  if (typeof module === "object" && module.exports) module.exports = NB; else root.NB = NB;
})(typeof self !== "undefined" ? self : this, function () {
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

  function newId(prefix) {
    const d = new Date(), p = (n) => String(n).padStart(2, "0");
    let r = ""; while (r.length < 6) r += Math.random().toString(36).slice(2);
    return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${r.slice(0, 6)}`;
  }

  // inline formatting; equations are set aside first so * inside them is never formatting,
  // while bold or italic may still wrap a whole equation
  function inline(s) {
    const math = [];
    let t = s.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+?\$/g, (m) => "\u0000" + (math.push(m) - 1) + "\u0000");
    t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>')
      .replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, "$1<i>$2</i>");
    return t.replace(/\u0000(\d+)\u0000/g, (_, i) => math[+i]);
  }

  function renderMd(md) {
    const lines = esc(md).split("\n"), out = [];
    let para = [], list = [];
    const flushP = () => { if (para.length) out.push(`<p>${inline(para.join("<br>"))}</p>`); para = []; };
    const flushL = () => { if (list.length) out.push(`<ul>${list.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`); list = []; };
    for (const ln of lines) {
      let m;
      if ((m = ln.match(/^(#{1,2})\s+(.*)$/))) { flushP(); flushL(); out.push(`<h${m[1].length + 2}>${inline(m[2])}</h${m[1].length + 2}>`); }
      else if ((m = ln.match(/^\s*[-*]\s+(.*)$/))) { flushP(); list.push(m[1]); }
      else if (!ln.trim()) { flushP(); flushL(); }
      else { flushL(); para.push(ln); }
    }
    flushP(); flushL();
    return out.join("");
  }

  const ID_RX = /(?:arXiv:\s*)?\b((?:\d{2}(?:0[1-9]|1[0-2]))\.\d{4,5})(?:v\d+)?\b|\b([a-z-]+(?:\.[A-Z]{2})?\/\d{7})\b/g;
  const validNew = (id) => { const yy = +id.slice(0, 2), mm = +id.slice(2, 4); return mm >= 1 && mm <= 12 && (yy > 7 || (yy === 7 && mm >= 1)); };
  function arxivIds(text) {
    const out = [];
    for (const m of String(text || "").matchAll(ID_RX)) {
      const id = m[1] || m[2];
      if (m[1] && !validNew(m[1])) continue;
      if (!out.includes(id)) out.push(id);
    }
    return out;
  }
  // link ids in text nodes only (never inside tags or existing links)
  function linkArxiv(html) {
    return html.split(/(<a\b[\s\S]*?<\/a>|<[^>]+>)/).map((part, i) => i % 2 ? part : part.replace(ID_RX, (all, n, o) => {
      const id = n || o; if (n && !validNew(n)) return all;
      return `<a href="https://arxiv.org/abs/${id}" target="_blank" rel="noopener">${all}</a>`;
    })).join("");
  }

  function blockText(b) {
    if (b.type === "text") return b.md || "";
    if (b.type === "deck") return [b.note || "", ...Object.keys(b.notes || {}).filter((k) => !(b.gone && b.gone[k] && b.gone[k].on)).sort((x, y) => x - y).map((k) => b.notes[k].md || "")].join("\n");
    return [b.note || "", b.url || ""].join("\n");
  }
  function pageEntry(page) {
    const text = (page.blocks || []).map(blockText).join("\n");
    const plain = text.replace(/[#*_`>\[\]()]/g, " ").replace(/\s+/g, " ").trim();
    return { id: page.id, parent: page.parent || "", title: page.title || "", date: page.date || "", labels: page.labels || [], updated: page.updated || 0,
      papers: arxivIds(text), snippet: plain.slice(0, 140), text: plain.slice(0, 6000) };
  }

  function searchIndex(entries, query) {
    const words = String(query || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return entries.slice();
    return entries.filter((e) => { const hay = [e.title, ...(e.labels || []), e.text || e.snippet].join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); });
  }

  function mergeNotes(a = {}, b = {}) {
    const out = { ...b };
    for (const k of Object.keys(a)) if (!out[k] || (a[k].t || 0) > (out[k].t || 0)) out[k] = a[k];
    return out;
  }
  // merge two copies of a page: per block the newer edit wins (deck notes per slide), deletions are kept
  // (page.removed = {blockId: time}), and the block order comes from the copy edited last
  function mergePage(local, remote) {
    if (!remote) return local;
    const removed = { ...(remote.removed || {}) };
    for (const [k, t] of Object.entries(local.removed || {})) removed[k] = Math.max(removed[k] || 0, t);
    const localNewer = (local.updated || 0) >= (remote.updated || 0);
    const [base, other] = localNewer ? [local, remote] : [remote, local];
    const O = new Map((other.blocks || []).map((b) => [b.id, b]));
    const pick = (b) => {
      const o = O.get(b.id); if (!o) return b;
      const [l, r] = localNewer ? [b, o] : [o, b];
      const win = (l.t || 0) >= (r.t || 0) ? l : r;
      return win.type === "deck" ? { ...win, notes: mergeNotes(l.notes, r.notes), gone: mergeNotes(l.gone, r.gone) } : win;
    };
    const blocks = (base.blocks || []).map(pick);
    const ids = new Set(blocks.map((b) => b.id));
    (other.blocks || []).forEach((b, i) => {
      if (ids.has(b.id)) return;
      const prev = i > 0 ? blocks.findIndex((x) => x.id === other.blocks[i - 1].id) : -1;
      blocks.splice(prev + 1 || (i === 0 ? 0 : blocks.length), 0, b); ids.add(b.id);
    });
    const kept = blocks.filter((b) => !(removed[b.id] >= (b.t || 0)));
    return { ...(localNewer ? local : remote), blocks: kept, removed, updated: Math.max(local.updated || 0, remote.updated || 0) };
  }

  // a draft kept on this device and the server copy: merge them so neither side's notes are lost
  function pickDraft(serverPage, draft) {
    if (!draft) return serverPage;
    if (!serverPage) return draft;
    return mergePage(draft, serverPage);
  }

  // subpages: each index entry names its parent page ("" = top level; a missing parent counts as top level)
  function childrenOf(entries, id) {
    const ids = new Set(entries.map((e) => e.id));
    return entries.filter((e) => (id ? e.parent === id : !e.parent || !ids.has(e.parent)));
  }
  function pathTo(entries, id) {
    const by = new Map(entries.map((e) => [e.id, e])), out = [];
    let e = by.get(id);
    while (e && e.parent && by.has(e.parent) && out.length < entries.length) { e = by.get(e.parent); out.unshift(e); }
    return out;
  }
  function descendants(entries, id) {
    const out = [], seen = new Set([id]), todo = [id];
    while (todo.length) for (const c of childrenOf(entries, todo.shift())) if (!seen.has(c.id)) { seen.add(c.id); out.push(c); todo.push(c.id); }
    return out;
  }

  return { childrenOf, pathTo, descendants, esc, newId, renderMd, arxivIds, linkArxiv, pageEntry, searchIndex, mergePage, pickDraft };
});
