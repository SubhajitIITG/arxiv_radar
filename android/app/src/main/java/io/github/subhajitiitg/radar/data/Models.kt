package io.github.subhajitiitg.radar.data

import org.json.JSONArray
import org.json.JSONObject

/** One paper: an arXiv preprint / cross-list, or a journal publication. */
data class Paper(
    val key: String,          // unique: arXiv id, or "pub:<doi>"
    val arxiv: String,        // arXiv id or ""
    val title: String,
    val authors: List<String>,
    val date: String,         // YYYY-MM-DD
    val primary: String,
    val abstract: String,
    val topics: List<String>,
    val tags: List<String>,
    val subtopics: List<String>,
    val match: Double,
    val why: List<String>,
    val watch: List<String>,
    val aim: String,
    val result: String,
    val cites: Int,
    val inspire: Long,
    val texkey: String,
    val journalRef: String,   // "PRD 112, 035012" or arXiv journal_ref
    val doi: String,
    val pub: String,          // "PRL" | "PRD" | "JHEP" | "EPJC" | "PLB" | ""
    val lite: Boolean = false,
    val raw: String = "",
    val cats: List<String> = emptyList(),
    val version: Int = 0,
    val replaced: Boolean = false,   // a new version listed under arXiv "Replacements"
    val listed: String = "",         // arXiv listing day (as on arxiv.org/list/<cat>/new)
) {
    val listingDay: String get() = listed.ifEmpty { approxListing(date) }
    val kind: Kind
        get() = when {
            pub.isNotEmpty() -> Kind.PUBLISHED
            replaced -> Kind.REPLACED
            primary.isEmpty() || primary in HEP -> Kind.PREPRINT
            else -> Kind.CROSS
        }
    val area: String get() = topics.firstOrNull() ?: "other"
    fun isMatch(threshold: Double) = match >= threshold
    val absUrl: String get() = if (arxiv.isNotEmpty()) "https://arxiv.org/abs/$arxiv" else "https://doi.org/$doi"
    val pdfUrl: String? get() = if (arxiv.isNotEmpty()) "https://arxiv.org/pdf/$arxiv" else null

    companion object {
        val HEP = setOf("hep-ph", "hep-ex", "hep-lat")

        private fun JSONArray?.strings(): List<String> =
            if (this == null) emptyList() else List(length()) { optString(it) }

        fun fromJson(o: JSONObject): Paper {
            val id = o.optString("id")
            val pub = o.optString("pub")
            val doi = o.optString("doi")
            val arxiv = o.optString("arxiv").ifEmpty { if (id.startsWith("doi:")) "" else id }
            val summary = o.optJSONObject("summary")
            return Paper(
                key = if (pub.isNotEmpty()) "pub:" + doi.ifEmpty { id } else id,
                arxiv = arxiv,
                title = o.optString("title"),
                authors = o.optJSONArray("authors").strings(),
                date = o.optString("date"),
                primary = o.optString("primary"),
                abstract = o.optString("abstract"),
                topics = o.optJSONArray("topics").strings().ifEmpty { listOf("other") },
                tags = o.optJSONArray("tags").strings(),
                subtopics = o.optJSONArray("subtopics").strings(),
                match = o.optDouble("match", 0.0).let { if (it.isNaN()) 0.0 else it },
                why = o.optJSONArray("why").strings(),
                watch = o.optJSONArray("watch").strings(),
                aim = summary?.optString("aim") ?: "",
                result = summary?.optString("result") ?: "",
                cites = o.optInt("cites", 0),
                inspire = o.optLong("inspire", 0),
                texkey = o.optString("texkey"),
                journalRef = o.optString("jref").ifEmpty { o.optString("journal") },
                doi = doi,
                pub = pub,
                raw = o.toString(),
                cats = o.optJSONArray("cats").strings(),
                version = o.optInt("version", 0),
                listed = o.optString("listed"),
            )
        }

        /** Compact row from data/index/YYYY.json: [id, date, title, authors, topics, tags, match, cites, primary, subtopics] */
        fun fromIndexRow(r: JSONArray): Paper = Paper(
            key = r.optString(0), arxiv = r.optString(0), title = r.optString(2),
            authors = r.optString(10).takeIf { it.isNotEmpty() }?.split("; ") ?: listOf(r.optString(3)), date = r.optString(1), primary = r.optString(8),
            abstract = "", topics = r.optJSONArray(4).strings().ifEmpty { listOf("other") },
            tags = r.optJSONArray(5).strings(), subtopics = r.optJSONArray(9).strings(),
            match = r.optDouble(6, 0.0), why = emptyList(), watch = emptyList(), aim = "", result = "",
            cites = r.optInt(7, 0), inspire = 0, texkey = "", journalRef = "", doi = "", pub = "", lite = true,
        )
    }
}

enum class Kind(val label: String) { PREPRINT("Preprint"), CROSS("Cross-list"), PUBLISHED("Published"), REPLACED("Replacement") }

data class Citing(val title: String, val arxiv: String, val inspire: Long, val authors: List<String>, val date: String, val refers: List<String>, val self: Boolean) {
    val url: String get() = if (arxiv.isNotEmpty()) "https://arxiv.org/abs/$arxiv" else "https://inspirehep.net/literature/$inspire"
}

/** Research areas in priority order. */
val AREAS = listOf("flavor", "eft", "collider", "neutrino", "cosmo", "ml")
val AREA_NAME = mapOf("flavor" to "Flavor", "eft" to "EFT", "collider" to "Collider", "neutrino" to "Neutrino", "cosmo" to "DM & Cosmo", "ml" to "AI/ML",
    "dm" to "DM & Cosmo", "baryo" to "DM & Cosmo", "other" to "Other")
fun areaPriority(a: String) = AREAS.indexOf(a).let { if (it < 0) 99 else it }
val JOURNALS = listOf("PRL", "PRD", "JHEP", "EPJC", "PLB", "NPB")

/** Light LaTeX clean-up for titles/abstracts shown as plain text. */
fun tex(s: String): String {
    var t = s
    val map = listOf(
        "\\to" to "→", "\\rightarrow" to "→", "\\mu" to "μ", "\\tau" to "τ", "\\nu" to "ν", "\\ell" to "ℓ", "\\gamma" to "γ",
        "\\pi" to "π", "\\Lambda" to "Λ", "\\lambda" to "λ", "\\alpha" to "α", "\\beta" to "β", "\\chi" to "χ", "\\eta" to "η",
        "\\psi" to "ψ", "\\phi" to "φ", "\\Upsilon" to "Υ", "\\Xi" to "Ξ", "\\Sigma" to "Σ", "\\sigma" to "σ", "\\Delta" to "Δ",
        "\\delta" to "δ", "\\epsilon" to "ε", "\\varepsilon" to "ε", "\\theta" to "θ", "\\omega" to "ω", "\\rho" to "ρ",
        "\\kappa" to "κ", "\\pm" to "±", "\\times" to "×", "\\simeq" to "≃", "\\sim" to "∼", "\\approx" to "≈", "\\lesssim" to "≲",
        "\\gtrsim" to "≳", "\\leq" to "≤", "\\geq" to "≥", "\\le" to "≤", "\\ge" to "≥", "\\infty" to "∞", "\\bar" to "",
        "\\overline" to "", "\\mathrm" to "", "\\rm" to "", "\\text" to "", "\\mathcal" to "", "\\boldsymbol" to "", "\\," to " ",
    )
    for ((a, b) in map) t = t.replace(a, b)
    return t.replace("$", "").replace("{", "").replace("}", "").replace("\\", "").replace(Regex("\\s+"), " ").trim()
}


/** One researcher in the People directory. [areas] = papers per area. */
data class Person(
    val id: Long, val name: String, val bai: String, val institution: String, val country: String, val cc: String,
    val role: String, val papers: Int, val cites: Int, val areas: Map<String, Int>, val tags: List<String>, val last: String,
) {
    private val total = areas.values.sum().coerceAtLeast(1)
    fun share(area: String): Double = (areas[area] ?: 0).toDouble() / total
    val flag: String get() = if (cc.length == 2) cc.uppercase().map { Character.toChars(0x1F1E6 + (it - 'A')).concatToString() }.joinToString("") else ""
}

class People(val updated: String, val since: String, val minPapers: Int, val list: List<Person>) {
    val countries: List<Pair<String, Int>> by lazy { list.groupingBy { it.country.ifEmpty { "Unknown" } }.eachCount().toList().sortedByDescending { it.second } }

    companion object {
        fun fromJson(o: org.json.JSONObject): People {
            val arr = o.optJSONArray("people") ?: org.json.JSONArray()
            val list = List(arr.length()) { i ->
                val r = arr.getJSONArray(i)
                val ar = r.optJSONObject(9)
                val areas = LinkedHashMap<String, Int>().apply { ar?.keys()?.forEach { k -> put(k, ar.optInt(k)) } }
                val tg = r.optJSONArray(10)
                Person(r.optLong(0), r.optString(1), r.optString(2), r.optString(3), r.optString(4), r.optString(5), r.optString(6),
                    r.optInt(7), r.optInt(8), areas, tg?.let { t -> List(t.length()) { t.optString(it) } } ?: emptyList(), r.optString(11))
            }
            return People(o.optString("updated"), o.optString("since"), o.optInt("min_papers", 3), list)
        }
    }
}


/** Sections as on arXiv: new submissions in hep-ph, hep-ex, hep-lat, then cross-lists, then replacements (journal papers last). */
private val SECTION = listOf("hep-ph", "hep-ex", "hep-lat")
val SECTION_NAME = listOf("New submissions · hep-ph", "New submissions · hep-ex", "New submissions · hep-lat", "Cross-lists", "Replacements")
fun Paper.section(): Int = when (kind) {
    Kind.PUBLISHED -> 9
    Kind.REPLACED -> 4
    Kind.CROSS -> 3
    Kind.PREPRINT -> SECTION.indexOf(primary).coerceAtLeast(0)
}

/** arXiv listing order: by section, then by arXiv number. */
val ARXIV_ORDER: Comparator<Paper> = compareBy<Paper> { it.section() }
    .thenComparator { a, b -> arxivIdCompare(a.arxiv.ifEmpty { a.key }, b.arxiv.ifEmpty { b.key }) }

fun arxivIdCompare(a: String, b: String): Int {
    val x = a.split('.', '/'); val y = b.split('.', '/')
    for (i in 0 until minOf(x.size, y.size)) {
        val u = x[i].toLongOrNull(); val v = y[i].toLongOrNull()
        val c = if (u != null && v != null) u.compareTo(v) else x[i].compareTo(y[i])
        if (c != 0) return c
    }
    return x.size - y.size
}


/** arXiv holidays: no 14:00 ET submission deadline (info.arxiv.org/help/availability.html). Same list as scripts/update.py. */
private val ARXIV_HOLIDAYS = setOf(
    "2025-12-25", "2026-01-01", "2026-01-19", "2026-06-19", "2026-07-03", "2026-09-07", "2026-10-12", "2026-11-11", "2026-12-25",
    "2027-01-01", "2027-01-18", "2027-02-15", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-10-11", "2027-11-11",
    "2027-12-24", "2027-12-31",
)

private fun noDeadline(d: java.time.LocalDate): Boolean {
    if (d.dayOfWeek.value >= 6 || d.toString() in ARXIV_HOLIDAYS) return true
    if (d.monthValue == 11 && d.dayOfWeek == java.time.DayOfWeek.THURSDAY) {  // Thanksgiving: 4th Thursday
        val firstThu = java.time.LocalDate.of(d.year, 11, 1).with(java.time.temporal.TemporalAdjusters.firstInMonth(java.time.DayOfWeek.THURSDAY))
        if (d == firstThu.plusDays(21)) return true
    }
    return false
}

/** Submission day -> arXiv listing day, assuming submission before the 14:00 ET deadline (fallback when the data has no listing day). */
fun approxListing(date: String): String {
    var d = runCatching { java.time.LocalDate.parse(date) }.getOrNull() ?: return date
    while (noDeadline(d)) d = d.plusDays(1)
    do d = d.plusDays(1) while (d.dayOfWeek.value >= 6)
    return d.toString()
}

fun prevMonth(m: String): String {
    val y = m.take(4).toInt(); val mo = m.drop(5).toInt()
    return if (mo == 1) "${y - 1}-12" else "%d-%02d".format(y, mo - 1)
}
