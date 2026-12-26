// Visitor counting for Flavor Radar: GoatCounter (no cookies) and Google Analytics,
// shared with subhajitiitg.github.io. Only the tab name is sent (#today, #jobs ...),
// never search words or anything after it. Off on local copies.
(() => {
  if (!/github\.io$/.test(location.hostname)) return;
  const GC = "subhajitkala", GA = "G-JJGC1RH6VJ";
  const tab = () => (location.hash.slice(1).split(/[/?&=:]/)[0] || "today").replace(/[^a-z0-9-]/gi, "").slice(0, 30);
  const path = () => location.pathname + "#" + tab();
  // GoatCounter: count every tab change ourselves
  window.goatcounter = { no_onload: true };
  const gc = document.createElement("script"); gc.async = true; gc.src = "https://gc.zgo.at/count.js";
  gc.dataset.goatcounter = `https://${GC}.goatcounter.com/count`;
  const gcCount = () => window.goatcounter && window.goatcounter.count && window.goatcounter.count({ path: path(), title: "Flavor Radar: " + tab() });
  gc.onload = gcCount; document.head.append(gc);
  // Google Analytics
  const ga = document.createElement("script"); ga.async = true; ga.src = "https://www.googletagmanager.com/gtag/js?id=" + GA; document.head.append(ga);
  window.dataLayer = window.dataLayer || []; window.gtag = function () { dataLayer.push(arguments); };
  gtag("js", new Date());
  gtag("config", GA, { send_page_view: false });
  const gaCount = () => gtag("event", "page_view", { page_location: location.origin + path(), page_title: "Flavor Radar: " + tab() });
  gaCount();
  let last = tab();
  addEventListener("hashchange", () => { const t = tab(); if (t === last) return; last = t; gcCount(); gaCount(); });
})();
