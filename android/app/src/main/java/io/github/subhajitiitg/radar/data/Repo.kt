package io.github.subhajitiitg.radar.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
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
        /** Files checked this recently are read from the device without asking the network again. */
        const val REUSE = 30 * 60_000L
        private val LOCKS = ConcurrentHashMap<String, Mutex>()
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
    @Volatile private var daysFor = ""

    val allMonths: List<String> get() = (mainMonths + archMonths).distinct().sorted()

    /** Copies checked before this moment (app start, or the last data update) are always asked about again. */
    @Volatile private var validSince = Long.MAX_VALUE
    private fun cacheFile(url: String) = File(dir, url.substringAfter("github.io/").replace('/', '_'))
    /** URLs answered by the server (200 or 304) in this session, as opposed to served from the on-device copy. */
    private val reached = ConcurrentHashMap.newKeySet<String>()

    /** The on-device copy when it was checked less than [reuseMs] ago; otherwise the network, asking with the
     *  stored ETag so an unchanged file costs a tiny "304 Not Modified"; the on-device copy when offline. */
    private suspend fun text(url: String, fresh: Boolean, reuseMs: Long = 0, anyAge: Boolean = false): String? = withContext(Dispatchers.IO) {
        // one download per file at a time, so a body and its ETag always belong together
        LOCKS.getOrPut(url) { Mutex() }.withLock { fetch(url, fresh, reuseMs, anyAge) }
    }

    private fun fetch(url: String, fresh: Boolean, reuseMs: Long, anyAge: Boolean): String? {
        val f = cacheFile(url)
        val tag = File(f.path + ".etag")
        if (!fresh && reuseMs > 0 && f.exists() && System.currentTimeMillis() - f.lastModified() < reuseMs &&
            (anyAge || f.lastModified() >= validSince)) return f.readText()
        try {
            val c = URL(url).openConnection() as HttpURLConnection
            c.connectTimeout = 10000; c.readTimeout = 30000
            if (fresh) c.setRequestProperty("Cache-Control", "no-cache")
            if (f.exists() && tag.exists()) c.setRequestProperty("If-None-Match", tag.readText())
            c.setRequestProperty("User-Agent", "FlavorRadar-Android")
            when (c.responseCode) {
                200 -> {
                    val body = c.inputStream.bufferedReader().use { it.readText() }
                    // write to a temporary file and rename, so a crash mid-write never leaves a broken copy
                    val tmp = File.createTempFile("download", ".tmp", dir)
                    tmp.writeText(body)
                    tag.delete() // never leave the old ETag next to a new body
                    if (!tmp.renameTo(f)) { try { f.writeText(body) } finally { tmp.delete() } }
                    c.getHeaderField("ETag")?.let { tag.writeText(it) }
                    reached.add(url)
                    return body
                }
                304 -> if (f.exists()) { f.setLastModified(System.currentTimeMillis()); reached.add(url); return f.readText() }
            }
        } catch (_: Exception) { /* offline */ }
        return if (f.exists()) f.readText() else null
    }

    /** Parses a downloaded JSON array; a broken on-device copy is deleted (and fetched again next time) instead of crashing. */
    private suspend fun <T> parseArray(url: String, t: String, item: (JSONArray, Int) -> T): List<T> = withContext(Dispatchers.Default) {
        runCatching { val arr = JSONArray(t); List(arr.length()) { item(arr, it) } }.getOrElse {
            cacheFile(url).delete(); File(cacheFile(url).path + ".etag").delete(); emptyList()
        }
    }

    /** Load the month index, stats and citations. Returns true when the data changed. */
    suspend fun refresh(fresh: Boolean = true): Boolean {
        val idxText = text(MAIN + "index.json", fresh) ?: return false
        val idx = runCatching { JSONObject(idxText) }.getOrElse { cacheFile(MAIN + "index.json").delete(); return false }
        val before = updated
        val now = idx.optString("updated")
        val oldLatest = latestDay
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
        // days with papers: from stats.json (keys of "days" per month); 1 MB, so only read again when the data changed
        if (daysFor != now || days.isEmpty()) text(MAIN + "stats.json", fresh)?.let { st -> runCatching { JSONObject(st) }.getOrNull() }?.let { o ->
            val d = ArrayList<String>()
            // arXiv listing days (as on arxiv.org/list/<cat>/new); older stats only have submission days
            for (m in mainMonths) {
                val st = o.optJSONObject(m) ?: continue
                st.optJSONObject("listed")?.keys()?.forEach { d.add(it) }
                    ?: st.optJSONObject("days")?.keys()?.forEach { d.add(approxListing(it)) }
            }
            days = d.distinct().sorted()
            // only a copy the server just gave us counts; an old on-device copy is read again next time
            if (MAIN + "stats.json" in reached) daysFor = now
        }
        text(ARCH + "index.json", fresh)?.let { a -> runCatching { JSONObject(a) }.getOrNull() }?.let { o ->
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
        if (before != now) {
            validSince = System.currentTimeMillis(); months.clear(); pubs.clear(); others.clear(); repl.clear()
            val y0 = minOf(oldLatest.ifEmpty { latestDay }, latestDay).take(4) // at New Year the finished year changes too
            years.keys.filter { it >= y0 }.forEach { years.remove(it) }
        }
        updated = now
        loaded = true
        return before.isNotEmpty() && before != now
    }

    suspend fun month(m: String): List<Paper> = months[m] ?: run {
        val url = if (m !in mainMonths && m in archMonths) "${ARCH}papers/$m.json" else "${MAIN}papers/$m.json"
        val t = text(url, false, REUSE) ?: return emptyList()
        parseArray(url, t) { a, i -> Paper.fromJson(a.getJSONObject(i)) }.let { withOv(it) }.also { if (it.isNotEmpty()) months[m] = it }
    }

    suspend fun published(m: String): List<Paper> = pubs[m] ?: run {
        if (m !in pubMonths) return emptyList()
        val url = if (m !in mainPub && m in archPub) "${ARCH}published/$m.json" else "${MAIN}published/$m.json"
        val t = text(url, false, REUSE) ?: return emptyList()
        parseArray(url, t) { a, i -> Paper.fromJson(a.getJSONObject(i)) }.let { withOv(it) }.also { if (it.isNotEmpty()) pubs[m] = it }
    }

    suspend fun year(y: String): List<Paper> = years[y] ?: run {
        val url = if (y !in mainYears && y in archYears) "${ARCH}index/$y.json" else "${MAIN}index/$y.json"
        // a finished year changes only through citation counts: reuse its copy for a day
        val past = y < latestDay.take(4)
        val settled = past && cacheFile(url).lastModified() > yearSettled(y)
        val t = text(url, false, if (settled) 24 * 3600_000L else REUSE, anyAge = settled) ?: return emptyList()
        parseArray(url, t) { a, i -> Paper.fromIndexRow(a.getJSONArray(i)) }.let { withOv(it) }.also { if (it.isNotEmpty()) years[y] = it }
    }

    /** A year's last listings and late replacements arrive in early January: a copy older than that may miss them. */
    private fun yearSettled(y: String) = runCatching { LocalDate.of(y.toInt() + 1, 1, 8).atStartOfDay(java.time.ZoneOffset.UTC).toInstant().toEpochMilli() }.getOrDefault(Long.MAX_VALUE)

    private val yearText = ConcurrentHashMap<String, Pair<List<Paper>, List<String>>>()

    /** A year's papers with their search text already normalised (computed once per loaded year, off the main thread). */
    suspend fun yearForSearch(y: String): List<Pair<Paper, String>> {
        val ps = year(y)
        yearText[y]?.takeIf { it.first === ps }?.let { return ps.zip(it.second) }
        val n = withContext(Dispatchers.Default) { ps.map { SearchNorm.norm(it.title + " " + it.key + " " + it.tags.joinToString(" ")) } }
        yearText[y] = ps to n
        return ps.zip(n)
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
        val url = "${MAIN}replaced/$m.json"
        val t = text(url, false, REUSE) ?: return emptyList()
        parseArray(url, t) { a, i -> a.getJSONObject(i).let { o -> Paper.fromJson(o).copy(replaced = true, date = o.optString("updated")) } }.also { if (it.isNotEmpty()) repl[m] = it }
    }

    /** Papers outside the research areas ("Full arXiv"): main repo from 2026-06, archive before. */
    suspend fun other(m: String): List<Paper> = others[m] ?: run {
        val main = text("${MAIN}other/$m.json", false, REUSE)
        val url = if (main != null) "${MAIN}other/$m.json" else "${ARCH}other/$m.json"
        val t = main ?: text(url, false, REUSE) ?: return emptyList()
        parseArray(url, t) { a, i -> Paper.fromJson(a.getJSONObject(i)) }.let { withOv(it) }.also { if (it.isNotEmpty()) others[m] = it }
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

    fun clearPrivate() { overlay.clear(); peopleCache = null; months.clear(); pubs.clear(); others.clear(); years.clear(); yearText.clear() }

    suspend fun people(fresh: Boolean = false): People? = peopleCache?.takeIf { !fresh } ?: run {
        val t = text(MAIN + "people.json", fresh, REUSE) ?: return null
        withContext(Dispatchers.Default) { runCatching { People.fromJson(JSONObject(t)) }.getOrNull() }?.also { peopleCache = it }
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
