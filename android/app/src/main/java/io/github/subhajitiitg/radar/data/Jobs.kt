package io.github.subhajitiitg.radar.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.time.LocalDate
import java.time.temporal.ChronoUnit

/** One job (owner-only Jobs page; built daily from INSPIRE-HEP and AcademicJobsOnline into the private repo). */
data class Job(
    val id: String, val source: String, val title: String, val institution: String, val region: String,
    val deadline: String, val posted: String, val firstSeen: String, val url: String, val apply: String, val ajo: String,
    val areas: List<String>, val tags: List<String>, val why: List<String>, val match: Double,
    val summary: String, val fields: List<String>, val contact: String,
    val lettersVia: String = "", val lettersDetail: String = "", val lettersN: String = "",
) {
    /** How recommendation letters are submitted, as a short label. */
    val lettersLabel: String get() = when (lettersVia) {
        "ajo" -> "Letters via AJO"; "email" -> "Letters by e-mail"; "interfolio" -> "Letters via Interfolio"
        "portal" -> "Letters via institute portal"; "request" -> "Referee names now, letters later"; "check" -> "Letters: see the ad"; else -> ""
    } + if (lettersN.isNotEmpty() && lettersVia.isNotEmpty()) " · $lettersN" else ""
    /** In your field: one of the main areas, or a match to your research profile. */
    val mine: Boolean get() = areas.any { it in MAIN_AREAS } || why.isNotEmpty()
    val daysLeft: Long? get() = runCatching { ChronoUnit.DAYS.between(LocalDate.now(), LocalDate.parse(deadline)) }.getOrNull()

    companion object {
        val MAIN_AREAS = setOf("flavor", "eft", "collider", "neutrino", "cosmo")
        private fun JSONArray?.strs() = if (this == null) emptyList() else List(length()) { optString(it) }
        fun from(o: JSONObject) = Job(
            o.optString("id"), o.optString("source"), o.optString("title"), o.optString("institution"), o.optString("region"),
            o.optString("deadline"), o.optString("posted"), o.optString("first_seen"), o.optString("url"), o.optString("apply"), o.optString("ajo"),
            o.optJSONArray("areas").strs(), o.optJSONArray("tags").strs(), o.optJSONArray("why").strs(), o.optDouble("match", 0.0),
            o.optString("summary"), o.optJSONArray("fields").strs(), o.optString("contact"),
            o.optJSONObject("letters")?.optString("via").orEmpty(), o.optJSONObject("letters")?.optString("detail").orEmpty(), o.optJSONObject("letters")?.optString("n").orEmpty(),
        )
    }
}

val JOB_STATUS = linkedMapOf("saved" to "Saved", "applied" to "Applied", "interview" to "Interview", "offer" to "Offer", "rejected" to "Rejected")

/** Jobs list + your applications (private/jobs.json, private/jobs_track.json). */
class Jobs(ctx: Context, private val owner: Owner) {
    private val prefs = ctx.getSharedPreferences("jobs", Context.MODE_PRIVATE)
    var list: List<Job> = emptyList(); private set
    var updated = ""; private set
    var failed: List<String> = emptyList(); private set
    /** Hours since the list was refreshed (large when unknown). */
    val ageHours: Long get() = runCatching {
        val t = java.time.LocalDateTime.parse(updated.removeSuffix(" UTC").replace(' ', 'T'))
        java.time.Duration.between(t, java.time.LocalDateTime.now(java.time.ZoneOffset.UTC)).toHours()
    }.getOrDefault(100000L)
    var track: JSONObject = JSONObject(); private set
    private var sha: String? = null

    suspend fun load(): Boolean {
        val t = owner.get("jobs.json") ?: return false
        withContext(Dispatchers.Default) {
            val o = JSONObject(t); updated = o.optString("updated")
            failed = o.optJSONArray("failed")?.let { a -> List(a.length()) { a.optString(it) } } ?: emptyList()
            val a = o.optJSONArray("jobs") ?: JSONArray()
            list = List(a.length()) { Job.from(a.getJSONObject(it)) }
        }
        owner.getWithSha("jobs_track.json")?.let { (txt, s) -> track = runCatching { JSONObject(txt) }.getOrDefault(JSONObject()); sha = s }
        return true
    }

    fun status(id: String) = track.optJSONObject(id)?.optString("status").orEmpty()
    fun note(id: String) = track.optJSONObject(id)?.optString("note").orEmpty()

    /** Change status / note of a job and save to the private repo (shared with the website). */
    suspend fun edit(job: Job?, id: String, status: String? = null, note: String? = null): String? {
        val r = track.optJSONObject(id) ?: JSONObject().also { track.put(id, it) }
        val today = LocalDate.now().toString()
        status?.let { r.put("status", if (r.optString("status") == it) "" else it); if (it == "applied" && !r.has("applied_on")) r.put("applied_on", today) }
        note?.let { r.put("note", it) }
        r.put("updated", today)
        job?.let { r.put("snap", JSONObject().put("title", it.title).put("institution", it.institution).put("deadline", it.deadline).put("url", it.url)) }
        val res = owner.put("jobs_track.json", track.toString(1), sha, "Jobs: update applications (Android)")
        if (res.first != null) sha = res.first
        else if (res.second == "conflict") { // changed on the website meanwhile: merge and retry once
            val mine = JSONObject(track.toString())
            load()
            mine.keys().forEach { k -> track.put(k, mine.get(k)) }
            owner.put("jobs_track.json", track.toString(1), sha, "Jobs: update applications (Android)").first?.let { sha = it; return null }
            return "Could not save"
        }
        return res.second
    }

    // ---- alerts (background check) ----
    var alerts: Boolean
        get() = prefs.getBoolean("alerts", true)
        set(v) = prefs.edit().putBoolean("alerts", v).apply()

    /** Jobs in your field not seen before (the first check only remembers them). */
    fun newInField(): List<Job> {
        val seen = prefs.getStringSet("seen", null)
        val ids = list.map { it.id }.toSet()
        prefs.edit().putStringSet("seen", ((seen ?: emptySet()) + ids)).apply()
        if (seen == null) return emptyList()
        return list.filter { it.id !in seen && it.mine }
    }

    /** Deadline reminders: Saved jobs 5, 3 and 1 day before; jobs in your field you have not acted on, 2 days before. */
    fun dueReminders(): List<Pair<Job, Long>> {
        val sent = prefs.getStringSet("reminded", emptySet())!!.toMutableSet()
        val out = mutableListOf<Pair<Job, Long>>()
        for (j in list) {
            val d = j.daysLeft ?: continue
            if (d < 0) continue
            val st = status(j.id)
            val step = when {
                st == "saved" && d <= 1 -> "1"
                st == "saved" && d <= 3 -> "3"
                st == "saved" && d <= 5 -> "5"
                st.isEmpty() && j.mine && d <= 2 -> "2"
                else -> null
            } ?: continue
            val key = "${j.id}:$step"
            if (key !in sent) { sent += key; out += j to d }
        }
        prefs.edit().putStringSet("reminded", sent).apply()
        return out.sortedBy { it.second }
    }
}
