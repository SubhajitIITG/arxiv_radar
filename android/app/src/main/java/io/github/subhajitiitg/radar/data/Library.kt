package io.github.subhajitiitg.radar.data

import android.content.Context
import android.util.Base64
import androidx.compose.runtime.mutableStateMapOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

enum class Status(val label: String) { TOREAD("To read"), READING("Reading"), DONE("Done") }

data class Saved(val paper: Paper, val status: Status, val note: String, val updated: Long, val added: Long = updated)

/**
 * Reading list + notes on the device (observable from Compose), with
 *  - export/import in the same JSON format as the website backup, and
 *  - optional sync through a private GitHub repository (file library.json), shared with the website.
 */
class Library(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("library", Context.MODE_PRIVATE)
    private val delPrefs = ctx.getSharedPreferences("library_deleted", Context.MODE_PRIVATE)
    private val syncPrefs = ctx.getSharedPreferences("library_sync", Context.MODE_PRIVATE)
    val items = mutableStateMapOf<String, Saved>()
    var onChange: (() -> Unit)? = null

    init {
        prefs.all.forEach { (k, v) -> runCatching { items[k] = fromStored(k, JSONObject(v as String)) } }
    }

    // ------------------------------------------------------------ storage format (same as the website)
    private fun paperJson(p: Paper): JSONObject = runCatching { JSONObject(p.raw) }.getOrElse {
        JSONObject().put("id", p.arxiv.ifEmpty { p.key }).put("title", p.title).put("date", p.date).put("primary", p.primary)
            .put("authors", JSONArray(p.authors)).put("topics", JSONArray(p.topics)).put("tags", JSONArray(p.tags))
            .put("abstract", p.abstract).put("summary", JSONObject().put("aim", p.aim).put("result", p.result))
    }

    private fun toStored(s: Saved) = JSONObject().put("p", paperJson(s.paper)).put("status", s.status.name.lowercase())
        .put("note", s.note).put("added", s.added).put("updated", s.updated)

    private fun fromStored(key: String, o: JSONObject): Saved {
        val pj = o.optJSONObject("p") ?: JSONObject(o.optString("paper", "{}")) // older app format used "paper"
        val p = Paper.fromJson(pj).copy(key = key)
        val st = runCatching { Status.valueOf(o.optString("status", "toread").uppercase()) }.getOrDefault(Status.TOREAD)
        return Saved(p, st, o.optString("note"), o.optLong("updated"), o.optLong("added", o.optLong("updated")))
    }

    private fun persist(s: Saved) { prefs.edit().putString(s.paper.key, toStored(s).toString()).apply(); delPrefs.edit().remove(s.paper.key).apply() }
    private fun changed() { onChange?.invoke() }

    fun has(key: String) = items.containsKey(key)
    fun toggle(p: Paper) {
        if (has(p.key)) {
            items.remove(p.key); prefs.edit().remove(p.key).apply()
            delPrefs.edit().putLong(p.key, System.currentTimeMillis()).apply()
        } else save(p)
        changed()
    }
    fun save(p: Paper) {
        val now = System.currentTimeMillis()
        val s = Saved(p, Status.TOREAD, items[p.key]?.note ?: "", now, items[p.key]?.added ?: now)
        items[p.key] = s; persist(s)
    }
    fun setNote(p: Paper, note: String) {
        val now = System.currentTimeMillis()
        val s = (items[p.key] ?: Saved(p, Status.TOREAD, "", now, now)).copy(note = note, updated = now)
        items[p.key] = s; persist(s); changed()
    }
    fun setStatus(key: String, st: Status) {
        items[key]?.let { val s = it.copy(status = st, updated = System.currentTimeMillis()); items[key] = s; persist(s); changed() }
    }

    // ------------------------------------------------------------ export / import / merge
    fun exportJson(): String {
        val lib = JSONObject(); items.values.forEach { lib.put(it.paper.key, toStored(it)) }
        val del = JSONObject(); delPrefs.all.forEach { (k, v) -> del.put(k, v as Long) }
        return JSONObject().put("v", 1).put("updated", System.currentTimeMillis()).put("lib", lib).put("deleted", del).toString()
    }

    /** Merge another library (backup file or the synced copy): newest change per paper wins; deletions apply too. */
    fun merge(remote: JSONObject): Int {
        val rlib = remote.optJSONObject("lib") ?: JSONObject()
        val rdel = remote.optJSONObject("deleted") ?: JSONObject()
        var n = 0
        rdel.keys().forEach { k -> val t = rdel.optLong(k); if (t > delPrefs.getLong(k, 0)) delPrefs.edit().putLong(k, t).apply() }
        rlib.keys().forEach { k ->
            val o = rlib.optJSONObject(k) ?: return@forEach
            val u = o.optLong("updated")
            if (u > (items[k]?.updated ?: -1)) { runCatching { val s = fromStored(k, o); items[k] = s; prefs.edit().putString(k, toStored(s).toString()).apply(); n++ } }
        }
        delPrefs.all.forEach { (k, v) ->
            val t = v as Long
            val it = items[k]
            if (it != null && it.updated <= t) { items.remove(k); prefs.edit().remove(k).apply() }
        }
        return n
    }

    // ------------------------------------------------------------ GitHub sync (private repository)
    var syncRepo: String
        get() = syncPrefs.getString("repo", "") ?: ""
        set(v) = syncPrefs.edit().putString("repo", v.trim().removePrefix("https://github.com/").trimEnd('/')).apply()
    var syncToken: String
        get() = syncPrefs.getString("token", "") ?: ""
        set(v) = syncPrefs.edit().putString("token", v.trim()).apply()
    var lastSync: String
        get() = syncPrefs.getString("last", "") ?: ""
        private set(v) = syncPrefs.edit().putString("last", v).apply()
    val syncEnabled get() = syncRepo.isNotEmpty() && syncToken.isNotEmpty()

    private fun conn(url: String, method: String = "GET", raw: Boolean = false): HttpURLConnection =
        (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method; connectTimeout = 15000; readTimeout = 30000
            setRequestProperty("Authorization", "Bearer $syncToken")
            setRequestProperty("Accept", if (raw) "application/vnd.github.raw+json" else "application/vnd.github+json")
            setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
            setRequestProperty("User-Agent", "FlavorRadar-Android")
        }

    /** Pull, merge, push. Returns a short status message. */
    suspend fun sync(): String = withContext(Dispatchers.IO) {
        if (!syncEnabled) return@withContext "Sync is not set up."
        val url = "https://api.github.com/repos/$syncRepo/contents/library.json"
        try {
            repeat(3) {
                var sha: String? = null
                var remote = JSONObject()
                val g = conn(url)
                when (g.responseCode) {
                    401 -> return@withContext "GitHub rejected the token."
                    404 -> if (conn("https://api.github.com/repos/$syncRepo").responseCode != 200) return@withContext "Repository $syncRepo not found, or the token has no access."
                    200 -> {
                        val j = JSONObject(g.inputStream.bufferedReader().use { it.readText() })
                        sha = j.optString("sha")
                        val content = j.optString("content")
                        val text = if (content.isNotEmpty()) String(Base64.decode(content, Base64.DEFAULT), Charsets.UTF_8)
                        else conn(url, raw = true).inputStream.bufferedReader().use { it.readText() }
                        remote = JSONObject(text.ifBlank { "{}" })
                    }
                    else -> return@withContext "GitHub error ${g.responseCode}"
                }
                withContext(Dispatchers.Main) { merge(remote) }
                val out = withContext(Dispatchers.Main) { exportJson() }
                val body = JSONObject().put("message", "Library sync (Android)")
                    .put("content", Base64.encodeToString(out.toByteArray(Charsets.UTF_8), Base64.NO_WRAP))
                if (sha != null) body.put("sha", sha)
                val p = conn(url, "PUT").apply { doOutput = true; setRequestProperty("Content-Type", "application/json") }
                p.outputStream.use { it.write(body.toString().toByteArray()) }
                when (p.responseCode) {
                    200, 201 -> {
                        lastSync = java.time.LocalDateTime.now().toString().take(16).replace('T', ' ')
                        return@withContext "Synced · ${items.size} paper${if (items.size == 1) "" else "s"}"
                    }
                    409, 422 -> Unit // changed meanwhile: merge again
                    403 -> return@withContext "The token cannot write (needs Contents: Read and write)."
                    else -> return@withContext "GitHub error ${p.responseCode} while saving"
                }
            }
            "Sync conflict, try again."
        } catch (e: Exception) {
            "No connection to GitHub."
        }
    }
}

/** Small key/value settings. */
class Settings(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("settings", Context.MODE_PRIVATE)
    var lastSeenUpdate: String
        get() = prefs.getString("lastSeenUpdate", "") ?: ""
        set(v) = prefs.edit().putString("lastSeenUpdate", v).apply()
    var notify: Boolean
        get() = prefs.getBoolean("notify", true)
        set(v) = prefs.edit().putBoolean("notify", v).apply()
    /** Papers already announced in a notification (newest few hundred), so each is announced once. */
    var notified: List<String>
        get() = (prefs.getString("notified", "") ?: "").split(",").filter { it.isNotEmpty() }
        set(v) = prefs.edit().putString("notified", v.takeLast(400).joinToString(",")).apply()
}
