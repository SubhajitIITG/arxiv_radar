package io.github.subhajitiitg.radar.data

import android.content.Context
import androidx.compose.runtime.mutableStateMapOf
import org.json.JSONObject

enum class Status(val label: String) { TOREAD("To read"), READING("Reading"), DONE("Done") }

data class Saved(val paper: Paper, val status: Status, val note: String, val updated: Long)

/** Reading list + notes, stored on the device (SharedPreferences). Observable from Compose. */
class Library(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("library", Context.MODE_PRIVATE)
    val items = mutableStateMapOf<String, Saved>()

    init {
        prefs.all.forEach { (k, v) ->
            runCatching {
                val o = JSONObject(v as String)
                val p = Paper.fromJson(JSONObject(o.getString("paper")))
                items[k] = Saved(p.copy(key = k), Status.valueOf(o.optString("status", "TOREAD")), o.optString("note"), o.optLong("updated"))
            }
        }
    }

    private fun persist(s: Saved) {
        val raw = s.paper.raw.ifEmpty {
            JSONObject().put("id", s.paper.arxiv.ifEmpty { s.paper.key }).put("title", s.paper.title).put("date", s.paper.date)
                .put("primary", s.paper.primary).put("authors", org.json.JSONArray(s.paper.authors)).toString()
        }
        prefs.edit().putString(s.paper.key, JSONObject().put("paper", raw).put("status", s.status.name)
            .put("note", s.note).put("updated", s.updated).toString()).apply()
    }

    fun has(key: String) = items.containsKey(key)
    fun toggle(p: Paper) {
        if (has(p.key)) { items.remove(p.key); prefs.edit().remove(p.key).apply() }
        else save(p)
    }
    fun save(p: Paper) { val s = Saved(p, Status.TOREAD, items[p.key]?.note ?: "", System.currentTimeMillis()); items[p.key] = s; persist(s) }
    fun setNote(p: Paper, note: String) {
        val s = (items[p.key] ?: Saved(p, Status.TOREAD, "", 0)).copy(note = note, updated = System.currentTimeMillis())
        items[p.key] = s; persist(s)
    }
    fun setStatus(key: String, st: Status) { items[key]?.let { val s = it.copy(status = st, updated = System.currentTimeMillis()); items[key] = s; persist(s) } }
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
}
