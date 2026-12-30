package io.github.subhajitiitg.radar.data

import java.text.Normalizer

/** Search normaliser, the same rules as assets/search-core.js on the web; tests/fixtures/search_cases.json holds the
 *  cases both must pass. Query and paper text go through the same norm(), so R(D*), R(D^{(*)}) and $R_{D^*}$ all
 *  become "rd*", and b->s, b→s and $b \to s$ all become "b>s". */
object SearchNorm {
    private val GREEK = mapOf('α' to "alpha", 'β' to "beta", 'γ' to "gamma", 'δ' to "delta", 'ε' to "epsilon", 'ϵ' to "epsilon",
        'ζ' to "zeta", 'η' to "eta", 'θ' to "theta", 'ι' to "iota", 'κ' to "kappa", 'λ' to "lambda", 'μ' to "mu", 'µ' to "mu",
        'ν' to "nu", 'ξ' to "xi", 'π' to "pi", 'ρ' to "rho", 'σ' to "sigma", 'ς' to "sigma", 'τ' to "tau", 'υ' to "upsilon",
        'φ' to "phi", 'ϕ' to "phi", 'χ' to "chi", 'ψ' to "psi", 'ω' to "omega", 'ℓ' to "ell")
    private val MATH = Regex("\\$([^$]*)\\$")
    private val MARKS = Regex("[\\u0300-\\u036f]")
    private val GREEK_RX = Regex("[\\u03b1-\\u03c9\\u03f5\\u03d5\\u00b5\\u2113]")
    private val STAR = Regex("\\\\(?:ast|star)(?![a-z])|[∗⋆]")
    private val ARROW = Regex("\\s*(?:\\\\(?:to|rightarrow|longrightarrow|Rightarrow)(?![a-z])|->|=>|[→⟶⇒])\\s*", RegexOption.IGNORE_CASE)
    private val DROP = Regex("\\\\(?:mathrm|mathit|mathbf|mathcal|mathsf|boldsymbol|text|textrm|rm|bf|it|bar|overline|hat|tilde|vec|left|right|big|bigg|Big|Bigg|displaystyle)(?![a-z])", RegexOption.IGNORE_CASE)
    private val SPACING = Regex("\\\\[,;:! ]")
    private val COMMAND = Regex("\\\\([a-z]+)")
    private val PAREN_STAR = Regex("\\(\\*\\)")
    private val PUNCT = Regex("[\${}^_()\\\\]")
    private val SIGN = Regex("([a-z])[+-](?![0-9])")
    private val ARXIV = Regex("\\barxiv:\\s*")
    private val VERSION = Regex("\\b(\\d{4}\\.\\d{4,5})v\\d+\\b")
    private val OUR = Regex("(flav|col|behavi|neighb)our")
    private val MATH_MARKED = Regex("\\u0002([^\\u0003]*)\\u0003?")
    private val WS = Regex("\\s+")

    fun norm(s: String?): String {
        var t = s ?: ""
        t = MATH.replace(t) { "\u0002" + it.groupValues[1] + "\u0003" }
        t = MARKS.replace(Normalizer.normalize(t, Normalizer.Form.NFKD), "").lowercase()
        t = GREEK_RX.replace(t) { GREEK[it.value[0]] ?: it.value }
        t = STAR.replace(t, "*")
        t = ARROW.replace(t, ">")
        t = SPACING.replace(DROP.replace(t, ""), "")
        t = COMMAND.replace(t) { it.groupValues[1] }
        t = PAREN_STAR.replace(t, "*")
        t = PUNCT.replace(t, "")
        t = SIGN.replace(t) { it.groupValues[1] }
        t = VERSION.replace(ARXIV.replace(t, "")) { it.groupValues[1] } // arXiv:2612.42145v2 -> 2612.42145
        t = OUR.replace(t) { it.groupValues[1] + "or" }                   // British and American spelling alike
        t = MATH_MARKED.replace(t) { WS.replace(it.groupValues[1], "") }
        return WS.replace(t.replace("\u0002", "").replace("\u0003", ""), " ").trim()
    }

    fun words(q: String): List<String> = norm(q).split(" ").filter { it.isNotEmpty() }
    fun hit(normText: String, ws: List<String>) = ws.all { normText.contains(it) }
    fun matches(text: String, q: String) = hit(norm(text), words(q))
}
