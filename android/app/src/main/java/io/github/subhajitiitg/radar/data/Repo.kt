package io.github.subhajitiitg.radar.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.util.concurrent.ConcurrentHashMap

/**
 * Reads the Flavor Radar data published on GitHub Pages (main repo + long-term archive),
 * keeps an on-device copy for offline use, and caches parsed months in memory.
 */
class Repo(private val ctx: Context) {
    companion object {
        const val MAIN = "https://subhajitiitg.github.io/arxiv_radar/data/"
        const val ARCH = "https://subhajitiitg.github.io/arxiv_radar_archive/data/"
        const val SITE = "https://subhajitiitg.github.io/arxiv_radar/"
    }

    private val dir = File(ctx.filesDir, "cache").apply { mkdirs() }
    val owner = Owner(ctx)
    private val overlay = ConcurrentHashMap<String, Map<String, Triple<Double, List<String>, List<String>>>>()

    /** Private "For you" scores for a year (owner only): id -> (match, themes, followed authors). */
    private suspend fun ov(y: String): Map<String, Triple<Double, List<String>, List<String>>> = overlay[y] ?: run {
        val t = owner.get("overlay/$y.json") ?: return emptyMap()
        withContext(Dispatchers.Default) {
            val o = JSONObject(t); val th = o.optJSONArray("themes"); val p = o.optJSONObject("p") ?: JSONObject()
            val names = List(th?.length() ?: 0) { th!!.optString(it) }
            val m = HashMap<String, Triple<Double, List<String>, List<String>>>()
            p.keys().forEach { k ->
                val e = p.getJSONArray(k)
                val w = e.optJSONArray(1); val a = e.optJSONArray(2)
                m[k] = Triple(e.optDouble(0, 0.0), List(w?.length() ?: 0) { names.getOrElse(w!!.optInt(it)) { "" } }, List(a?.length() ?: 0) { a!!.optString(it) })
            }
            m
        }.also { overlay[y] = it }
    }

    private suspend fun withOv(ps: List<Paper>): List<Paper> {
        if (!owner.isAdmin || ps.isEmpty()) return ps
        val maps = ps.map { it.date.take(4) }.distinct().associateWith { ov(it) }
        return ps.map { p -> maps[p.date.take(4)]?.get(p.arxiv.ifEmpty { if (p.doi.isNotEmpty()) "doi:${p.doi}" else p.key })?.let { (m, w, a) -> p.copy(match = m, why = w, watch = a) } ?: p }
    }
    private val months = ConcurrentHashMap<String, List<Paper>>()
    private val pubs = ConcurrentHashMap<String, List<Paper>>()
    private val years = ConcurrentHashMap<String, List<Paper>>()

    var updated = ""; private set
    var latestDay = ""; private set
    var threshold = 3.5; private set
    var profileThemes: List<String> = emptyList(); private set
    var mainMonths: List<String> = emptyList(); private set
    var archMonths: Set<String> = emptySet(); private set
    var mainYears: Set<String> = emptySet(); private set
    var archYears: Set<String> = emptySet(); private set
    var pubMonths: List<String> = emptyList(); private set
    private var mainPub: Set<String> = emptySet()
    private var archPub: Set<String> = emptySet()
    var days: List<String> = emptyList(); private set
    var subtopicShort: Map<String, String> = emptyMap(); private set
    var subtopicCat: Map<String, String> = emptyMap(); private set
    var citing: List<Citing> = emptyList(); private set
    var loaded = false; private set

    val allMonths: List<String> get() = (mainMonths + archMonths).distinct().sorted()

    /** Network first (bypassing HTTP caches when [fresh]); falls back to the on-device copy. */
    private suspend fun text(url: String, fresh: Boolean): String? = withContext(Dispatchers.IO) {
        val f = File(dir, url.substringAfter("github.io/").replace('/', '_'))
        try {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 15000; c.readTimeout = 30000
            if (fresh) c.setRequestProperty("Cache-Control", "no-cache")
            c.setRequestProperty("User-Agent", "FlavorRadar-Android")
            if (c.responseCode == 200) {
                val body = c.inputStream.bufferedReader().use { it.readText() }
                f.writeText(body)
                return@withContext body
            }
        } catch (_: Exception) { /* offline */ }
        if (f.exists()) f.readText() else null
    }

    /** Load the month index, stats and citations. Returns true when the data changed. */
    suspend fun refresh(fresh: Boolean = true): Boolean {
        val idxText = text(MAIN + "index.json", fresh) ?: return false
        val idx = JSONObject(idxText)
        val before = updated
        updated = idx.optString("updated")
        latestDay = idx.optString("latest_day")
        // the research profile is private (owner only)
        val prof = owner.get("profile.json")?.let { runCatching { JSONObject(it) }.getOrNull() }
        threshold = prof?.optDouble("match_threshold", 3.5) ?: 1e9
        profileThemes = prof?.optJSONArray("clusters")?.let { a -> List(a.length()) { a.getJSONObject(it).optString("label") } } ?: emptyList()
        mainMonths = idx.optJSONArray("months")?.let { a -> List(a.length()) { a.getJSONObject(it).optString("month") } }?.sorted() ?: emptyList()
        mainYears = idx.optJSONArray("years")?.let { a -> List(a.length()) { a.optString(it) }.toSet() } ?: emptySet()
        mainPub = idx.optJSONArray("published")?.let { a -> List(a.length()) { a.getJSONObject(it).optString("month") } }?.toSet() ?: emptySet()
        idx.optJSONArray("subtopics")?.let { a ->
            val sh = HashMap<String, String>(); val ct = HashMap<String, String>()
            for (i in 0 until a.length()) a.getJSONObject(i).let { sh[it.optString("label")] = it.optString("short"); ct[it.optString("short")] = it.optString("cat") }
            subtopicShort = sh; subtopicCat = ct
        }
        // days with papers: from stats.json (keys of "days" per month)
        text(MAIN + "stats.json", fresh)?.let { st ->
            val o = JSONObject(st)
            val d = ArrayList<String>()
            // arXiv listing days (as on arxiv.org/list/<cat>/new); older stats only have submission days
            for (m in mainMonths) {
                val st = o.optJSONObject(m) ?: continue
                st.optJSONObject("listed")?.keys()?.forEach { d.add(it) }
                    ?: st.optJSONObject("days")?.keys()?.forEach { d.add(approxListing(it)) }
            }
            days = d.distinct().sorted()
        }
        text(ARCH + "index.json", fresh)?.let { a ->
            val o = JSONObject(a)
            archMonths = o.optJSONArray("months")?.let { arr -> List(arr.length()) { arr.getJSONObject(it).optString("month") } }?.toSet() ?: emptySet()
            archYears = o.optJSONArray("years")?.let { arr -> List(arr.length()) { arr.optString(it) }.toSet() } ?: emptySet()
            archPub = o.optJSONArray("published")?.let { arr -> List(arr.length()) { arr.getJSONObject(it).optString("month") } }?.toSet() ?: emptySet()
        }
        pubMonths = (mainPub + archPub).sorted()
        citing = emptyList()
        owner.get("citing.json")?.let { c ->
            val arr = JSONObject(c).optJSONArray("papers") ?: JSONArray()
            citing = List(arr.length()) { i ->
                val o = arr.getJSONObject(i)
                Citing(o.optString("title"), o.optString("id"), o.optLong("inspire"),
                    o.optJSONArray("authors")?.let { a -> List(a.length()) { a.optString(it) } } ?: emptyList(),
                    o.optString("date"), o.optJSONArray("refers")?.let { a -> List(a.length()) { a.optString(it) } } ?: emptyList(),
                    o.optBoolean("self"))
            }
        }
        if (before != updated) { months.clear(); pubs.clear(); others.clear(); repl.clear(); years.keys.filter { it >= latestDay.take(4) }.forEach { years.remove(it) } }
        loaded = true
        return before.isNotEmpty() && before != updated
    }

    suspend fun month(m: String): List<Paper> = months[m] ?: run {
        val url = if (m !in mainMonths && m in archMonths) "${ARCH}papers/$m.json" else "${MAIN}papers/$m.json"
        val t = text(url, false) ?: return emptyList()
        withContext(Dispatchers.Default) { val arr = JSONArray(t); List(arr.length()) { Paper.fromJson(arr.getJSONObject(it)) } }.let { withOv(it) }.also { months[m] = it }
    }

    suspend fun published(m: String): List<Paper> = pubs[m] ?: run {
        if (m !in pubMonths) return emptyList()
        val t = text(if (m !in mainPub && m in archPub) "${ARCH}published/$m.json" else "${MAIN}published/$m.json", false) ?: return emptyList()
        withContext(Dispatchers.Default) { val arr = JSONArray(t); List(arr.length()) { Paper.fromJson(arr.getJSONObject(it)) } }.let { withOv(it) }.also { pubs[m] = it }
    }

    suspend fun year(y: String): List<Paper> = years[y] ?: run {
        val url = if (y !in mainYears && y in archYears) "${ARCH}index/$y.json" else "${MAIN}index/$y.json"
        val t = text(url, false) ?: return emptyList()
        withContext(Dispatchers.Default) { val arr = JSONArray(t); List(arr.length()) { Paper.fromIndexRow(arr.getJSONArray(it)) } }.let { withOv(it) }.also { years[y] = it }
    }

    /** Papers (and journal publications) between two dates. Long ranges use the compact yearly index. */
    suspend fun range(from: String, to: String, withPublished: Boolean = false): List<Paper> = coroutineScope {
        val longRange = LocalDate.parse(from).plusDays(366).isBefore(LocalDate.parse(to))
        if (longRange) {
            val ys = (from.take(4).toInt()..to.take(4).toInt()).map { it.toString() }
            ys.map { async { year(it) } }.awaitAll().flatten().filter { it.date in from..to }
        } else {
            val ms = allMonths.filter { it >= from.take(7) && it <= to.take(7) }
            val a = ms.map { async { month(it) } }
            val p = if (withPublished) ms.map { async { published(it) } } else emptyList()
            (a.awaitAll().flatten() + p.awaitAll().flatten()).filter { it.date in from..to }
        }
    }

    private val others = ConcurrentHashMap<String, List<Paper>>()
    private val repl = ConcurrentHashMap<String, List<Paper>>()

    /** New versions of earlier papers (arXiv "Replacements"), by the month of the new version. */
    suspend fun replaced(m: String): List<Paper> = repl[m] ?: run {
        val t = text("${MAIN}replaced/$m.json", false) ?: return emptyList()
        withContext(Dispatchers.Default) { val arr = JSONArray(t); List(arr.length()) { i -> arr.getJSONObject(i).let { o -> Paper.fromJson(o).copy(replaced = true, date = o.optString("updated")) } } }.also { repl[m] = it }
    }

    /** Papers outside the research areas ("Full arXiv"): main repo from 2026-06, archive before. */
    suspend fun other(m: String): List<Paper> = others[m] ?: run {
        val t = text("${MAIN}other/$m.json", false) ?: text("${ARCH}other/$m.json", false) ?: return emptyList()
        withContext(Dispatchers.Default) { val arr = JSONArray(t); List(arr.length()) { Paper.fromJson(arr.getJSONObject(it)) } }.let { withOv(it) }.also { others[m] = it }
    }

    /** Researcher directory (data/people.json, rebuilt weekly). */
    @Volatile private var peopleCache: People? = null
    /** Lifetime totals of an INSPIRE author (papers, citations, h-index), cached for the session. */
    private val lifeCache = ConcurrentHashMap<String, Triple<Int, Int, Int>>()
    fun lifetimeCached(bai: String) = lifeCache[bai]
    suspend fun lifetime(bai: String): Triple<Int, Int, Int>? = lifeCache[bai] ?: withContext(Dispatchers.IO) {
        runCatching {
            val c = URL("https://inspirehep.net/api/literature/facets?q=" + java.net.URLEncoder.encode("a $bai", "UTF-8") + "&facet_name=citation-summary").openConnection() as HttpURLConnection
            c.connectTimeout = 15000; c.readTimeout = 30000; c.setRequestProperty("User-Agent", "FlavorRadar-Android")
            val a = JSONObject(c.inputStream.bufferedReader().use { it.readText() }).getJSONObject("aggregations").getJSONObject("citation_summary")
            Triple(a.optInt("doc_count"), a.getJSONObject("citations").getJSONObject("buckets").getJSONObject("all").getJSONObject("citations_count").optDouble("value").toInt(),
                a.getJSONObject("h-index").getJSONObject("value").optInt("all"))
        }.getOrNull()
    }?.also { lifeCache[bai] = it }

    fun clearPrivate() { overlay.clear(); peopleCache = null; months.clear(); pubs.clear(); others.clear(); years.clear() }

    suspend fun people(fresh: Boolean = false): People? = peopleCache?.takeIf { !fresh } ?: run {
        val t = text(MAIN + "people.json", fresh) ?: return null
        withContext(Dispatchers.Default) { People.fromJson(JSONObject(t)) }.also { peopleCache = it }
    }

    /** Full record for a paper key (loads its month when only the index row is known). */
    suspend fun full(p: Paper): Paper {
        if (!p.lite) return p
        return month(p.date.take(7)).firstOrNull { it.key == p.key } ?: p
    }

    /** A paper's card shows at most six tags; topic lists also count the topics cut from the card. */
    fun hasTopic(p: Paper, tag: String) = tag in p.tags || p.subtopics.any { (subtopicShort[it]?.ifEmpty { null } ?: it) == tag }

    fun allTags(): List<Pair<String, List<String>>> {
        val groups = LinkedHashMap<String, MutableList<String>>()
        groups["exp"] = mutableListOf()
        groups["expc"] = mutableListOf()
        for (a in AREAS) groups[a] = mutableListOf()
        // PDG only marks papers by the Particle Data Group, whose Review is not on arXiv: its page would always be empty
        subtopicCat.forEach { (short, cat) -> if (short != "PDG") groups.getOrPut(cat) { mutableListOf() }.add(short) }
        groups["eft"]?.addAll(0, listOf("SMEFT", "LEFT", "HEFT", "HQET", "NRQCD", "SCET", "ChPT"))
        groups.remove("future")?.let { groups["future"] = it }  // after the areas
        groups["method"] = mutableListOf("exp", "lattice", "global fit", "2-loop", "LCSR", "AI/ML")
        return groups.map { (k, v) -> k to v.distinct() }.filter { it.second.isNotEmpty() }
    }
}
