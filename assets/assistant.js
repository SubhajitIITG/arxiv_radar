/* Ask Radar: Claude research assistant (chat with tools) + automatic monthly insights on Trends.
   Uses the user's own API key (Settings), stored only in this browser. Relies on globals from app.js. */
"use strict";

/* ---------------------------------------------------------------- tools run in the browser */
const RADAR_TOOLS = [
  {
    name: "search_papers",
    description: "Search the Flavor Radar database of hep-ph/hep-ex/hep-lat papers (research areas from 2000; all hep-ph/ex/lat papers from 2000 via include_outside_areas). Ranges over 6 months search titles/authors/tags only. Returns up to `limit` papers with id, date, title, tags, match score to the user's profile, and one-line aim/result. Use it to answer questions about recent work, find experimental results, or check what the user may have missed.",
    strict: true,
    input_schema: {
      type: "object", additionalProperties: false,
      required: ["query", "area", "from_month", "to_month", "experimental_only", "include_outside_areas", "sort_by_citations", "limit"],
      properties: {
        query: { type: "string", description: "Words that must all appear in title/abstract/authors/tags; empty string for no text filter." },
        area: { type: "string", enum: ["any", "flavor", "eft", "collider", "neutrino", "cosmo", "ml"] },
        from_month: { type: "string", description: "YYYY-MM, or empty for the last 2 months" },
        to_month: { type: "string", description: "YYYY-MM, or empty for the latest month" },
        experimental_only: { type: "boolean", description: "Only experimental papers (hep-ex primary)." },
        include_outside_areas: { type: "boolean", description: "Also search papers outside the user's five research areas (full arXiv)." },
        sort_by_citations: { type: "boolean", description: "Sort by INSPIRE citations (good for finding key papers over long periods) instead of match to the user." },
        limit: { type: "integer", description: "1-25" },
      },
    },
  },
  {
    name: "get_paper",
    description: "Full record of one paper by arXiv id: authors, abstract, tags, journal reference, INSPIRE citations.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string" } } },
  },
  {
    name: "monthly_trends",
    description: "Statistics for one month: paper counts per area and sub-topic (with previous month), rising phrases, the user's research themes, most cited papers.",
    strict: true,
    input_schema: { type: "object", additionalProperties: false, required: ["month"], properties: { month: { type: "string", description: "YYYY-MM or empty for latest" } } },
  },
];
const mini = (p) => ({ id: aid(p) || p.doi, date: p.date, title: p.title, area: p.topics?.[0], tags: p.tags, match: p.match || 0, ...(p.cites ? { citations: p.cites } : {}),
  aim: p.summary?.aim?.slice(0, 260), result: p.summary?.result?.slice(0, 260), ...(p.pub ? { journal: p.jref } : {}) });
async function runTool(name, input) {
  input = { query: "", area: "any", from_month: "", to_month: "", experimental_only: false, include_outside_areas: false, sort_by_citations: false, limit: 10, month: "", ...(input || {}) };
  if (name === "search_papers") {
    const to = S.months.includes(input.to_month) ? input.to_month : S.months.at(-1);
    const from = S.months.includes(input.from_month) ? input.from_month : S.months[Math.max(0, S.months.indexOf(to) - 1)];
    const long = monthsBetween(from, to).length > 6;
    let ps = long ? (await Promise.all([...new Set(monthsBetween(from, to).map((m) => m.slice(0, 4)))].map(getYear))).flat().filter((p) => p.date.slice(0, 7) >= from && p.date.slice(0, 7) <= to)
      : await getRange(from, to);
    if (input.include_outside_areas) ps = ps.concat(long ? (await Promise.all([...new Set(monthsBetween(from, to).map((m) => m.slice(0, 4)))].map(getOtherYear))).flat().filter((p) => p.date.slice(0, 7) >= from && p.date.slice(0, 7) <= to)
      : (await Promise.all(monthsBetween(from, to).map(getOther))).flat());
    const words = (input.query || "").toLowerCase().split(/\s+/).filter(Boolean);
    const res = ps.filter((p) => (input.area === "any" || p.topics.includes(input.area)) &&
      (!input.experimental_only || p.primary === "hep-ex") &&
      (!words.length || words.every((w) => (p.title + " " + (p.abstract || "") + " " + (p.tags || []).join(" ")).toLowerCase().includes(w) ||
        new RegExp(`(^|[\\s,.;'-])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[\\s,.;'-])`, "i").test(p.authors ? p.authors.join("; ") : (p.allAu || p.au)))))
      .sort(input.sort_by_citations ? (a, b) => (b.cites || 0) - (a.cites || 0) : (a, b) => (b.match || 0) - (a.match || 0) || b.date.localeCompare(a.date));
    return { total: res.length, months: `${from}..${to}`, papers: res.slice(0, Math.min(25, Math.max(1, input.limit || 10))).map(mini) };
  }
  if (name === "get_paper") {
    let p = paper(input.id);
    const mm = /^(\d{2})(\d{2})\.\d{4,5}$/.exec(input.id || "");
    if ((!p || p.lite) && mm) { // new-style ids encode the submission month (YYMM)
      const m0 = `20${mm[1]}-${mm[2]}`;
      for (const m of [m0, S.months[S.months.indexOf(m0) + 1]].filter((x) => S.months.includes(x))) { await getMonth(m); await getOther(m); p = S.byId.get(input.id) || p; if (p && !p.lite) break; }
    }
    if (p && p.lite) return { ...mini(p), authors: p.au, note: "Only index data available; open https://arxiv.org/abs/" + p.id };
    if (!p) return { error: "Not in the database. Try web search or arxiv.org." };
    return { ...mini(p), authors: p.authors.slice(0, 20), abstract: p.abstract, categories: p.cats, journal_ref: p.journal || p.jref || "", citations: p.cites ?? null, comment: p.comment || "" };
  }
  if (name === "monthly_trends") return trendDigest(S.months.includes(input.month) ? input.month : S.months.at(-1));
  return { error: "unknown tool" };
}
function trendDigest(m) {
  const st = S.stats[m], i = S.months.indexOf(m), pv = S.stats[S.months[i - 1]];
  const prev = Object.fromEntries((pv?.subtopics || []).map((s) => [s.label, s.n]));
  return { month: m, partial_month: m === S.months.at(-1), relevant_papers: st.total, previous_month_papers: pv?.total ?? null,
    areas: st.categories, subtopics: st.subtopics.slice(0, 30).map((s) => ({ topic: S.shortOf[s.label] || s.label, n: s.n, prev_month: prev[s.label] ?? 0 })),
    rising_phrases: st.trending.slice(0, 20).map((t) => ({ phrase: t.phrase, n: t.n, lift: t.lift })),
    user_themes: st.profile, matched_papers: st.n_match, most_cited: st.top_cited.slice(0, 6) };
}

/* ---------------------------------------------------------------- tool loop */
async function askWithTools(messages, { effort = "medium", onTool } = {}) {
  const c = await claude();
  for (let step = 0; step < 10; step++) {
    const msg = await c.beta.messages.create({
      model: MODEL, max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
      output_config: { effort },
      system: systemPrompt() + ` Today is ${S.days.at(-1)} (latest arXiv day in the database). ` +
        "You are the user's research companion inside the Flavor Radar app. Use search_papers / get_paper / monthly_trends for anything about recent papers instead of relying on memory, and web_search for context outside the database. " +
        "Cite papers by arXiv id in square brackets, e.g. [2611.12345]. Be concrete and brief; suggest specific papers or directions; say when the data is thin.",
      tools: [...RADAR_TOOLS, { type: "web_search_20260209", name: "web_search", max_uses: 3 }],
      messages,
    });
    messages.push({ role: "assistant", content: msg.content });
    if (msg.stop_reason === "refusal") throw new Error("Claude declined this request.");
    if (msg.stop_reason === "pause_turn") continue;
    if (msg.stop_reason === "tool_use") {
      const results = [];
      for (const b of msg.content) {
        if (b.type !== "tool_use") continue;
        onTool?.(b.name, b.input);
        try { results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(await runTool(b.name, b.input)) }); }
        catch (e) { results.push({ type: "tool_result", tool_use_id: b.id, content: String(e.message || e), is_error: true }); }
      }
      messages.push({ role: "user", content: results });
      continue;
    }
    if (msg.stop_reason === "max_tokens") throw new Error("The answer was cut off. Ask a narrower question.");
    return msg.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
  }
  throw new Error("Too many steps. Try a narrower question.");
}

/* ---------------------------------------------------------------- Gemini chat loop (function calling) */
const G_TOOLS = [{ functionDeclarations: RADAR_TOOLS.map((t) => ({ name: t.name, description: t.description, parameters: gSchema(t.input_schema) })) }];
async function geminiChat(history, { onTool } = {}) {
  const system = systemPrompt() + ` Today is ${S.days.at(-1)} (latest arXiv day in the database). ` +
    "You are the user's research companion inside the Flavor Radar app. Use search_papers / get_paper / monthly_trends for anything about recent papers instead of relying on memory. " +
    "Cite papers by arXiv id in square brackets, e.g. [2611.12345]. Be concrete and brief; say when the data is thin.";
  for (let step = 0; step < 10; step++) {
    const c = await gemini({ systemInstruction: { parts: [{ text: system }] }, contents: history, tools: G_TOOLS });
    const content = c.content || { role: "model", parts: [] };
    content.role = "model";
    history.push(content);
    const calls = (content.parts || []).filter((p) => p.functionCall);
    if (calls.length) {
      const parts = [];
      for (const p of calls) {
        onTool?.(p.functionCall.name);
        let res;
        try { res = await runTool(p.functionCall.name, p.functionCall.args || {}); } catch (e) { res = { error: String(e.message || e) }; }
        parts.push({ functionResponse: { name: p.functionCall.name, response: { result: res } } });
      }
      history.push({ role: "user", parts });
      continue;
    }
    return (content.parts || []).map((p) => p.text || "").join("");
  }
  throw new Error("Too many steps. Try a narrower question.");
}

/* ---------------------------------------------------------------- markdown-lite */
function md(text) {
  const lines = esc(text).split("\n");
  let html = "", list = null;
  const inline = (s) => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\[(\d{4}\.\d{4,5})\]/g, '[<a href="https://arxiv.org/abs/$1" target="_blank" rel="noopener">$1</a>]')
    .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  for (const l of lines) {
    const m = l.match(/^\s*(?:[-*•]|(\d+)\.)\s+(.*)/);
    if (m) {
      const t = m[1] ? "ol" : "ul";
      if (list !== t) { if (list) html += `</${list}>`; html += `<${t}>`; list = t; }
      html += `<li>${inline(m[2])}</li>`;
    } else {
      if (list) { html += `</${list}>`; list = null; }
      if (/^#{1,4}\s/.test(l)) html += `<p><b>${inline(l.replace(/^#+\s/, ""))}</b></p>`;
      else if (l.trim()) html += `<p>${inline(l)}</p>`;
    }
  }
  if (list) html += `</${list}>`;
  return html;
}

/* ---------------------------------------------------------------- chat UI */
let CHAT = lsGet("ar-chat", []); // Claude API message history (content blocks kept unchanged)
let GCHAT = lsGet("ar-chat-g", []); // Gemini history (contents with parts)
let LCHAT = lsGet("ar-chat-l", []); // local model history [{role, content}]
const STARTERS = [
  "What did I miss this week that is close to my work?",
  "Any new experimental results (LHCb, Belle II, BESIII, NA62) relevant to me?",
  "Which EFT topics are rising this month, and why?",
  "Suggest a project idea connecting my EDM / top-SMEFT work to recent papers.",
  "Who is working on dark-matter EFTs right now?",
];
function renderChat() {
  const log = $("#chatLog");
  const items = [];
  if (provider() === "gemini") {
    for (const m of GCHAT) {
      const text = (m.parts || []).map((p) => p.text || "").join("\n");
      const tools = (m.parts || []).filter((p) => p.functionCall).map((p) => p.functionCall.name.replace("_", " "));
      if (m.role === "user" && text.trim()) items.push(`<div class="msg u">${esc(text)}</div>`);
      if (m.role === "model" && (text.trim() || tools.length)) items.push(`<div class="msg a">${tools.length ? `<div class="tools">used: ${esc([...new Set(tools)].join(", "))}</div>` : ""}${md(text)}</div>`);
    }
  }
  if (provider() === "local") for (const m of LCHAT) {
    if (m.role === "user") items.push(`<div class="msg u">${esc(m.shown || m.content)}</div>`);
    if (m.role === "assistant") items.push(`<div class="msg a">${md(m.content)}</div>`);
  }
  for (const m of provider() !== "claude" ? [] : CHAT) {
    if (m.role === "user" && typeof m.content === "string") items.push(`<div class="msg u">${esc(m.content)}</div>`);
    if (m.role === "assistant") {
      const text = m.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
      const tools = m.content.filter((b) => b.type === "tool_use" || b.type === "server_tool_use").map((b) => b.name.replace("_", " "));
      if (text.trim() || tools.length) items.push(`<div class="msg a">${tools.length ? `<div class="tools">used: ${esc([...new Set(tools)].join(", "))}</div>` : ""}${md(text)}</div>`);
    }
  }
  const hasKey = aiReady();
  log.innerHTML = items.join("") || `<div class="msg a"><p>Ask me anything about recent hep-ph, hep-ex and hep-lat work. I can search the Radar database, read papers and look things up on the web.</p>
    ${hasKey ? "" : `<p class="muted small">No API key on this device: your question opens in <b>claude.ai</b> with the relevant papers attached. That works with any Claude account, free or paid.</p>`}</div>
    <div class="starters">${STARTERS.map((s) => `<button data-starter="${esc(s)}">${esc(s)}</button>`).join("")}</div>`;
  typeset(log);
  log.scrollTop = log.scrollHeight;
}
async function claudeHandoff(text, win) {
  // no API key: gather the most relevant papers locally and open claude.ai with them
  const words = text.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const last = S.months.at(-1), from = S.months[Math.max(0, S.months.length - 3)];
  const ps = await getRange(from, last);
  const scored = ps.map((p) => ({ p, s: words.reduce((n, w) => n + ((p.title + " " + (p.tags || []).join(" ") + " " + p.abstract).toLowerCase().includes(w) ? 1 : 0), 0) + (p.match || 0) / 10 }))
    .filter((x) => x.s > 0).sort((x, y) => y.s - x.s || y.p.date.localeCompare(x.p.date)).slice(0, 15).map((x) => x.p);
  const ctx = scored.map((p) => `- [${p.id}] ${p.title} (${p.date}; ${(p.tags || []).join(", ")})${p.summary?.result ? " — " + p.summary.result.slice(0, 180) : ""}`).join("\n");
  const prompt = `${text}\n\nContext: I use Flavor Radar (a daily arXiv digest for hep-ph/hep-ex/hep-lat). Recent papers that may be relevant (arXiv ids):\n${ctx || "(none found)"}\n\nUse these where helpful and cite them as arxiv.org/abs/<id>; search the web if you can for anything newer.`;
  if (win && !win.closed) win.location.href = CLAUDE_URL(prompt); else window.open(CLAUDE_URL(prompt), "_blank", "noopener");
}
async function sendChat(text) {
  if (!text.trim()) return;
  if (!aiReady()) {
    const win = window.open("", "_blank"); // open now, inside the click, so pop-up blockers allow it
    if (win) { win.opener = null; win.document.title = "Opening Claude…"; }
    const log = $("#chatLog");
    log.insertAdjacentHTML("beforeend", `<div class="msg u">${esc(text)}</div><div class="msg a"><p>No API key is saved on this device, so I've opened <b>claude.ai</b> in a new tab with your question and the most relevant recent papers filled in. It works with any Claude account, free or paid. To get answers right here instead, add an API key in <a href="#settings">Settings</a>.</p></div>`);
    log.scrollTop = log.scrollHeight;
    claudeHandoff(text, win);
    return;
  }
  if (provider() === "gemini") return sendGemini(text.trim());
  if (provider() === "local") return sendLocal(text.trim());
  CHAT.push({ role: "user", content: text.trim() });
  renderChat();
  const log = $("#chatLog");
  const status = htmlEl(`<div class="msg a"><span class="pulse"></span><span class="muted" data-s>Thinking…</span></div>`);
  log.appendChild(status); log.scrollTop = log.scrollHeight;
  $("#chatSend").disabled = true;
  try {
    // keep requests bounded: start at a question the user typed (never inside a tool exchange)
    let start = Math.max(0, CHAT.length - 30);
    while (start > 0 && !(CHAT[start].role === "user" && typeof CHAT[start].content === "string")) start--;
    const work = CHAT.slice(start);
    const startLen = work.length;
    await askWithTools(work, { onTool: (n) => { const s = $("[data-s]", status); if (s) s.textContent = n === "search_papers" ? "Searching papers…" : n === "get_paper" ? "Reading a paper…" : "Checking trends…"; } });
    CHAT = CHAT.slice(0, CHAT.length - startLen).concat(work);
    let keep = Math.max(0, CHAT.length - 60);
    while (keep > 0 && !(CHAT[keep].role === "user" && typeof CHAT[keep].content === "string")) keep--;
    CHAT = CHAT.slice(keep);
    if (!lsSet("ar-chat", CHAT)) { CHAT = CHAT.slice(-10); lsSet("ar-chat", CHAT); }
  } catch (err) {
    status.outerHTML = `<div class="msg a err">${esc(aiError(err))}${err.nokey ? ' <a href="#settings">Open Settings</a>' : ""}</div>`;
    CHAT.pop(); lsSet("ar-chat", CHAT);
    $("#chatSend").disabled = false;
    return;
  }
  $("#chatSend").disabled = false;
  renderChat();
}
async function relevantContext(text, n = 15) {
  const words = text.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const last = S.months.at(-1), from = S.months[Math.max(0, S.months.length - 3)];
  const ps = await getRange(from, last);
  return ps.map((p) => ({ p, s: words.reduce((k, w) => k + ((p.title + " " + (p.tags || []).join(" ") + " " + p.abstract).toLowerCase().includes(w) ? 1 : 0), 0) + (p.match || 0) / 10 }))
    .filter((x) => x.s > 0).sort((x, y) => y.s - x.s || y.p.date.localeCompare(x.p.date)).slice(0, n).map((x) => x.p)
    .map((p) => `- [${p.id}] ${p.title} (${p.date}; ${(p.tags || []).join(", ")})${p.summary?.result ? " — " + p.summary.result.slice(0, 200) : ""}`).join("\n");
}
async function sendLocal(text) {
  const status = htmlEl(`<div class="msg a"><span class="pulse"></span><span class="muted">Thinking (local model)…</span></div>`);
  LCHAT.push({ role: "user", content: text, shown: text });
  renderChat(); $("#chatLog").appendChild(status); $("#chatSend").disabled = true;
  try {
    const ctx = await relevantContext(text);
    const history = LCHAT.slice(-12).map((m, i, arr) => ({ role: m.role, content: i === arr.length - 1 ? `${text}\n\nRecent papers from the database that may be relevant (cite as [arXiv id]):\n${ctx || "(none found)"}` : m.content }));
    const system = systemPrompt() + ` Today is ${S.days.at(-1)}. Answer from the listed papers where possible, cite them as [arXiv id], and say when you are unsure.`;
    const reply = await localChatCompletion([{ role: "system", content: system }, ...history]);
    LCHAT.push({ role: "assistant", content: reply });
    LCHAT = LCHAT.slice(-40); lsSet("ar-chat-l", LCHAT);
  } catch (err) {
    status.outerHTML = `<div class="msg a err">${esc(aiError(err))}</div>`; LCHAT.pop(); $("#chatSend").disabled = false; return;
  }
  $("#chatSend").disabled = false; renderChat();
}
async function sendGemini(text) {
  GCHAT.push({ role: "user", parts: [{ text }] });
  renderChat();
  const log = $("#chatLog");
  const status = htmlEl(`<div class="msg a"><span class="pulse"></span><span class="muted" data-s>Thinking…</span></div>`);
  log.appendChild(status); log.scrollTop = log.scrollHeight;
  $("#chatSend").disabled = true;
  try {
    let start = Math.max(0, GCHAT.length - 30);
    while (start > 0 && !(GCHAT[start].role === "user" && (GCHAT[start].parts || []).some((p) => p.text))) start--;
    const work = GCHAT.slice(start), n0 = work.length;
    await geminiChat(work, { onTool: (n) => { const s = $("[data-s]", status); if (s) s.textContent = n === "search_papers" ? "Searching papers…" : n === "get_paper" ? "Reading a paper…" : "Checking trends…"; } });
    GCHAT = GCHAT.slice(0, GCHAT.length - n0).concat(work).slice(-60);
    while (GCHAT.length && !(GCHAT[0].role === "user" && (GCHAT[0].parts || []).some((p) => p.text))) GCHAT.shift();
    if (!lsSet("ar-chat-g", GCHAT)) { GCHAT = GCHAT.slice(-10); lsSet("ar-chat-g", GCHAT); }
  } catch (err) {
    status.outerHTML = `<div class="msg a err">${esc(aiError(err))}${err.nokey ? ' <a href="#settings">Open Settings</a>' : ""}</div>`;
    GCHAT.pop(); lsSet("ar-chat-g", GCHAT);
    $("#chatSend").disabled = false;
    return;
  }
  $("#chatSend").disabled = false;
  renderChat();
}
$("#askFab").onclick = () => { $("#chat").hidden = false; $("#askFab").hidden = true; renderChat(); $("#chatIn").focus(); };
$("#chatClose").onclick = () => { $("#chat").hidden = true; $("#askFab").hidden = false; };
$("#chatClear").onclick = () => { CHAT = []; GCHAT = []; LCHAT = []; lsSet("ar-chat", CHAT); lsSet("ar-chat-g", GCHAT); lsSet("ar-chat-l", LCHAT); renderChat(); };
$("#chatForm").onsubmit = (e) => { e.preventDefault(); const v = $("#chatIn").value; $("#chatIn").value = ""; sendChat(v); };
$("#chatIn").onkeydown = (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("#chatForm").requestSubmit(); } };
$("#chatLog").onclick = (e) => { const s = e.target.closest("[data-starter]"); if (s) sendChat(s.dataset.starter); };

/* ---------------------------------------------------------------- monthly insights on Trends */
const INSIGHT_SCHEMA = {
  type: "object", additionalProperties: false, required: ["headline", "shifts", "experiments", "openings", "watch"],
  properties: {
    headline: { type: "string", description: "One sentence: the most important movement this month for this researcher." },
    shifts: { type: "array", items: { type: "object", additionalProperties: false, required: ["topic", "note"], properties: { topic: { type: "string" }, note: { type: "string" } } }, description: "3-5 areas where activity is growing or shifting, with evidence (counts, papers)." },
    experiments: { type: "array", items: { type: "object", additionalProperties: false, required: ["id", "why"], properties: { id: { type: "string" }, why: { type: "string" } } }, description: "Up to 5 experimental papers (ids from the list) the user should not miss, and why." },
    openings: { type: "array", items: { type: "object", additionalProperties: false, required: ["idea", "why", "ids"], properties: { idea: { type: "string" }, why: { type: "string" }, ids: { type: "array", items: { type: "string" } } } }, description: "2-4 concrete research openings close to the user's work, grounded in listed papers." },
    watch: { type: "array", items: { type: "string" }, description: "2-3 things to keep an eye on next month." },
  },
};
async function runInsights(m, box, force = false) {
  const key = "insight:" + m;
  if (AI[key] && !force) return showInsights(m, box);
  box.innerHTML = `<span class="pulse"></span><span class="muted">${aiName()} is reading ${fmtMonth(m)}…</span>`;
  try {
    const ps = await getMonth(m);
    const exp = ps.filter((p) => p.primary === "hep-ex").sort((a, b) => (b.match || 0) - (a.match || 0)).slice(0, 40);
    const top = ps.filter((p) => !exp.includes(p)).sort((a, b) => (b.match || 0) - (a.match || 0)).slice(0, 60);
    const line = (p) => `[${p.id}] ${p.title} | ${(p.tags || []).join(", ")} | match ${p.match || 0}${p.cites ? ` | ${p.cites} cites` : ""}\n  ${p.summary.result || p.summary.aim}`;
    const user = `Monthly research briefing for ${m}.\n\nSTATISTICS (JSON):\n${JSON.stringify(trendDigest(m))}\n\nEXPERIMENTAL PAPERS:\n${exp.map(line).join("\n")}\n\nBEST-MATCHING THEORY PAPERS:\n${top.map(line).join("\n")}\n\n` +
      "Tell me where people are moving, which experimental results I may have missed, and concrete openings close to my work. Use only ids from the lists.";
    const out = await ask({ system: systemPrompt(), user, schema: INSIGHT_SCHEMA, effort: "medium" });
    AI[key] = { ...out, by: aiName(), at: Date.now() }; saveAI();
    showInsights(m, box);
  } catch (err) {
    box.innerHTML = `<span style="color:var(--bad)">${esc(aiError(err))}</span>${err.nokey ? ' <a href="#settings">Open Settings</a>' : ""}`;
  }
}
function showInsights(m, box) {
  const x = AI["insight:" + m];
  const link = (id) => { const p = paper(id); return `<a href="https://arxiv.org/abs/${esc(id)}" target="_blank" rel="noopener">${esc(p ? p.title : id)}</a>`; };
  box.innerHTML = `<div class="ih"><span class="kicker">AI insights · ${esc(x.by || "Claude")}</span><span class="grow"></span><button class="act" data-reinsight>Refresh</button><button class="act" data-askmore>Discuss in chat</button></div>
    <h3>${esc(x.headline)}</h3>
    <h4>Where people are moving</h4><ul>${x.shifts.map((s) => `<li><b>${esc(s.topic)}</b> · ${esc(s.note)}</li>`).join("")}</ul>
    ${x.experiments.length ? `<h4>Experimental results you may have missed</h4><ul>${x.experiments.map((e) => `<li>${link(e.id)} · ${esc(e.why)}</li>`).join("")}</ul>` : ""}
    <h4>Openings close to your work</h4><ul>${x.openings.map((o) => `<li><b>${esc(o.idea)}</b> · ${esc(o.why)}${o.ids.length ? ` (${o.ids.map((i) => `<a href="https://arxiv.org/abs/${esc(i)}" target="_blank" rel="noopener">${esc(i)}</a>`).join(", ")})` : ""}</li>`).join("")}</ul>
    <h4>Watch next</h4><ul>${x.watch.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>`;
  typeset(box);
}
const _renderTrends = VIEWS.trends;
VIEWS.trends = (q, el) => {
  _renderTrends(q, el);
  const m = S.months.includes(q.m) ? q.m : S.months.at(-1);
  const box = htmlEl(`<div class="insights" id="insights"></div>`);
  $(".head", el).after(box);
  const hasKey = aiReady();
  if (AI["insight:" + m]) showInsights(m, box);
  else if (hasKey && lsGet("ar-auto", true)) runInsights(m, box);
  else box.innerHTML = `<div class="ih"><span class="kicker">AI insights</span></div><p class="muted small" style="margin:0">${hasKey ? "" : 'Add a free Gemini key or a Claude key in <a href="#settings">Settings</a> and '}the AI will tell you where people are moving, which experimental results you may have missed, and openings close to your work.</p>
    ${hasKey ? `<div class="toolbar" style="margin-bottom:0"><button class="btn accent" data-runinsight>Analyse ${fmtMonth(m)}</button></div>` : ""}`;
  box.onclick = (e) => {
    if (e.target.closest("[data-reinsight]")) runInsights(m, box, true);
    if (e.target.closest("[data-runinsight]")) runInsights(m, box);
    if (e.target.closest("[data-askmore]")) { $("#askFab").click(); $("#chatIn").value = `About your ${fmtMonth(m)} insights: `; $("#chatIn").focus(); }
  };
};
