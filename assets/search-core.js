/* Search normaliser shared by every search box on the site. The Android app has the same rules in
   android/.../data/SearchNorm.kt; tests/fixtures/search_cases.json holds the cases both must pass.
   The query and the paper text go through the same norm(), so R(D*), R(D^{(*)}), $R_{D^*}$, R(D^\ast)
   and R_D* all become "rd*", and b->s, b→s and $b \to s$ all become "b>s". */
(function (root) {
  "use strict";
  const GREEK = { "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "ε": "epsilon", "ϵ": "epsilon", "ζ": "zeta", "η": "eta",
    "θ": "theta", "ι": "iota", "κ": "kappa", "λ": "lambda", "μ": "mu", "µ": "mu", "ν": "nu", "ξ": "xi", "π": "pi", "ρ": "rho",
    "σ": "sigma", "ς": "sigma", "τ": "tau", "υ": "upsilon", "φ": "phi", "ϕ": "phi", "χ": "chi", "ψ": "psi", "ω": "omega", "ℓ": "ell" };
  // TeX commands that only change the look of what follows
  const DROP = /\\(?:mathrm|mathit|mathbf|mathcal|mathsf|boldsymbol|text|textrm|rm|bf|it|bar|overline|hat|tilde|vec|left|right|big|bigg|Big|Bigg|displaystyle)(?![a-z])/gi;
  const ARROW = /\s*(?:\\(?:to|rightarrow|longrightarrow|Rightarrow)(?![a-z])|->|=>|[→⟶⇒])\s*/gi;

  function norm(s) {
    let t = String(s || "");
    // inside $...$ spaces carry no meaning ($\tau \nu$ is $\tau\nu$); mark maths now, drop its spaces last
    t = t.replace(/\$([^$]*)\$/g, "\u0002$1\u0003");
    t = t.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    t = t.replace(/[\u03b1-\u03c9\u03f5\u03d5\u00b5\u2113]/g, (c) => GREEK[c] || c);
    t = t.replace(/\\(?:ast|star)(?![a-z])|[∗⋆]/g, "*");
    t = t.replace(ARROW, ">");
    t = t.replace(DROP, "").replace(/\\[,;:! ]/g, "");
    t = t.replace(/\\([a-z]+)/g, "$1");     // \tau -> tau, \ell -> ell
    t = t.replace(/\(\*\)/g, "*");           // D^{(*)} -> D*
    t = t.replace(/[${}^_()\\]/g, "");
    t = t.replace(/([a-z])[+-](?![0-9])/g, "$1"); // charges and hyphens: mu^+mu^- -> mumu, heavy-flavour -> heavyflavour
    t = t.replace(/\barxiv:\s*/g, "").replace(/\b(\d{4}\.\d{4,5})v\d+\b/g, "$1"); // arXiv:2612.42145v2 -> 2612.42145
    t = t.replace(/(flav|col|behavi|neighb)our/g, "$1or");                         // British and American spelling alike
    t = t.replace(/\u0002([^\u0003]*)\u0003?/g, (_, m) => m.replace(/\s+/g, ""));
    return t.replace(/[\u0002\u0003]/g, "").replace(/\s+/g, " ").trim();
  }

  // the query, normalised, as its words; every word must occur in the normalised text
  const words = (q) => norm(q).split(" ").filter(Boolean);
  const hit = (normText, ws) => ws.every((w) => normText.includes(w));
  const matches = (text, q) => hit(norm(text), words(q));

  const api = { norm, words, hit, matches };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.SearchCore = api;
})(typeof self !== "undefined" ? self : this);
