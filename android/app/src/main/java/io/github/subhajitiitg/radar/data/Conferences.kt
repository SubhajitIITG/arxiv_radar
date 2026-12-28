package io.github.subhajitiitg.radar.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** One upcoming conference (owner-only Conferences page; built from INSPIRE-HEP into the private repo). */
data class Conference(
    val id: String, val title: String, val subtitle: String, val acronym: String, val series: List<String>,
    val city: String, val country: String, val opening: String, val closing: String,
    val url: String, val inspire: String, val categories: List<String>, val contact: String,
    val areas: List<String>, val tags: List<String>, val why: List<String>, val match: Double, val summary: String, val firstSeen: String,
    val abstractDl: String, val abstractState: String, val registrationDl: String, val dlFrom: String,
) {
    val mine: Boolean get() = areas.any { it in Job.MAIN_AREAS } || why.isNotEmpty()
    val where: String get() = listOf(city, country).filter { it.isNotEmpty() }.joinToString(", ")
    private fun days(d: String) = runCatching { ChronoUnit.DAYS.between(LocalDate.now(), LocalDate.parse(d)) }.getOrNull()
    val startsIn: Long? get() = days(opening)
    val isOver: Boolean get() = (days(closing.ifEmpty { opening }) ?: 0) < 0
    private val today get() = LocalDate.now().toString()
    val abstractOpen: Boolean get() = (abstractDl.isNotEmpty() && abstractDl >= today && abstractState != "closed") || abstractState == "open" || abstractState == "soon"
    val registrationOpen: Boolean get() = registrationDl.isNotEmpty() && registrationDl >= today
    /** open (a deadline still ahead), unknown (no deadline on the website), passed. */
    val state: String get() = when {
        abstractOpen || registrationOpen -> "open"
        abstractDl.isNotEmpty() || registrationDl.isNotEmpty() || abstractState.isNotEmpty() -> "passed"
        else -> "unknown"
    }
    val nextDeadline: String get() = listOfNotNull(abstractDl.takeIf { abstractOpen && it.isNotEmpty() }, registrationDl.takeIf { registrationOpen }).minOrNull().orEmpty()
    fun daysTo(d: String) = days(d)

    companion object {
        private fun JSONArray?.strs() = if (this == null) emptyList() else List(length()) { optString(it) }
        fun from(o: JSONObject): Conference {
            val d = o.optJSONObject("deadlines") ?: JSONObject()
            return Conference(
                o.optString("id"), o.optString("title"), o.optString("subtitle"), o.optString("acronym"), o.optJSONArray("series").strs(),
                o.optString("city"), o.optString("country"), o.optString("opening"), o.optString("closing"),
                o.optString("url"), o.optString("inspire"), o.optJSONArray("categories").strs(), o.optString("contact"),
                o.optJSONArray("areas").strs(), o.optJSONArray("tags").strs(), o.optJSONArray("why").strs(), o.optDouble("match", 0.0),
                o.optString("summary"), o.optString("first_seen"),
                d.optString("abstract"), d.optString("abstract_state"), d.optString("registration"), d.optString("from"),
            )
        }
    }
}

val CONF_STATUS = linkedMapOf("interested" to "Interested", "abstract" to "Abstract sent", "talk" to "Talk accepted", "registered" to "Registered", "attended" to "Attended")

/** Conference list + your plans (private/conferences.json, private/conf_track.json; shared with the website). */
class Conferences(private val owner: Owner) {
    var list: List<Conference> = emptyList(); private set
    var updated = ""; private set
    var failed: List<String> = emptyList(); private set
    val ageHours: Long get() = runCatching {
        val t = java.time.LocalDateTime.parse(updated.removeSuffix(" UTC").replace(' ', 'T'))
        java.time.Duration.between(t, java.time.LocalDateTime.now(java.time.ZoneOffset.UTC)).toHours()
    }.getOrDefault(100000L)
    var track: JSONObject = JSONObject(); private set
    private var sha: String? = null

    suspend fun load(): Boolean {
        val t = owner.get("conferences.json") ?: return false
        withContext(Dispatchers.Default) {
            val o = JSONObject(t); updated = o.optString("updated")
            failed = o.optJSONArray("failed")?.let { a -> List(a.length()) { a.optString(it) } } ?: emptyList()
            val a = o.optJSONArray("conferences") ?: JSONArray()
            list = List(a.length()) { Conference.from(a.getJSONObject(it)) }
        }
        owner.getWithSha("conf_track.json")?.let { (txt, s) -> track = runCatching { JSONObject(txt) }.getOrDefault(JSONObject()); sha = s }
        return true
    }

    fun status(id: String) = track.optJSONObject(id)?.optString("status").orEmpty()
    fun note(id: String) = track.optJSONObject(id)?.optString("note").orEmpty()

    suspend fun edit(c: Conference?, id: String, status: String? = null, note: String? = null): String? {
        val r = track.optJSONObject(id) ?: JSONObject().also { track.put(id, it) }
        status?.let { r.put("status", if (r.optString("status") == it) "" else it) }
        note?.let { r.put("note", it) }
        r.put("updated", LocalDate.now().toString())
        c?.let { r.put("snap", JSONObject().put("title", it.title).put("where", it.where).put("opening", it.opening).put("closing", it.closing).put("url", it.url.ifEmpty { it.inspire })) }
        val res = owner.put("conf_track.json", track.toString(1), sha, "Conferences: update plans (Android)")
        if (res.first != null) sha = res.first
        else if (res.second == "conflict") { // changed on the website meanwhile: merge and retry once
            val mine = JSONObject(track.toString())
            load()
            mine.keys().forEach { k -> track.put(k, mine.get(k)) }
            owner.put("conf_track.json", track.toString(1), sha, "Conferences: update plans (Android)").first?.let { sha = it; return null }
            return "Could not save"
        }
        return res.second
    }
}
