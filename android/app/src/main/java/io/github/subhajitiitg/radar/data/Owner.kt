package io.github.subhajitiitg.radar.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/**
 * Owner login: only a GitHub key that belongs to [OWNER] and can read the private repo unlocks
 * For you, Cited you, Library and People. Personal data is read from the private repo with that key.
 */
class Owner(ctx: Context) {
    companion object {
        const val OWNER = "SubhajitIITG"
        const val PRIV = "SubhajitIITG/arxiv_radar_library"
    }

    private val prefs = ctx.getSharedPreferences("owner", Context.MODE_PRIVATE)
    var token: String
        get() = prefs.getString("token", "") ?: ""
        private set(v) = prefs.edit().putString("token", v).apply()
    var login: String
        get() = prefs.getString("login", "") ?: ""
        private set(v) = prefs.edit().putString("login", v).apply()
    val isAdmin get() = token.isNotEmpty()
    /** GitHub answered 401 to the saved key (fine-grained keys expire). */
    @Volatile var rejected = false

    private fun conn(url: String, tok: String, raw: Boolean) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15000; readTimeout = 60000
        setRequestProperty("Authorization", "Bearer $tok")
        setRequestProperty("X-GitHub-Api-Version", "2022-11-28")
        setRequestProperty("Accept", if (raw) "application/vnd.github.raw+json" else "application/vnd.github+json")
        setRequestProperty("User-Agent", "FlavorRadar-Android")
    }

    /** A file under private/ of the private repo, or null. */
    suspend fun get(path: String, tok: String = token): String? = withContext(Dispatchers.IO) {
        if (tok.isEmpty()) return@withContext null
        runCatching {
            val c = conn("https://api.github.com/repos/$PRIV/contents/private/$path", tok, raw = true)
            if (c.responseCode == 401 && tok == token) rejected = true
            if (c.responseCode == 200) c.inputStream.bufferedReader().use { it.readText() } else null
        }.getOrNull()
    }

    /** Check the key with GitHub. Returns null when accepted, else the reason. */
    suspend fun logIn(tok: String): String? = withContext(Dispatchers.IO) {
        val t = tok.trim()
        val who = runCatching {
            val c = conn("https://api.github.com/user", t, raw = false)
            if (c.responseCode != 200) return@withContext "GitHub did not accept this key."
            JSONObject(c.inputStream.bufferedReader().use { it.readText() }).optString("login")
        }.getOrElse { return@withContext "No connection to GitHub." }
        if (!who.equals(OWNER, ignoreCase = true)) return@withContext "This key belongs to $who, not the owner."
        if (get("profile.json", t) == null) return@withContext "The key cannot read the private repo (it needs Contents access to arxiv_radar_library)."
        token = t; login = who; rejected = false
        null
    }

    fun logOut() { prefs.edit().clear().apply() }

    /** File content and its sha (needed to write it back). */
    suspend fun getWithSha(path: String): Pair<String, String>? = withContext(Dispatchers.IO) {
        if (token.isEmpty()) return@withContext null
        runCatching {
            val c = conn("https://api.github.com/repos/$PRIV/contents/private/$path", token, raw = false)
            if (c.responseCode != 200) return@runCatching null
            val o = JSONObject(c.inputStream.bufferedReader().use { it.readText() })
            String(android.util.Base64.decode(o.optString("content"), android.util.Base64.DEFAULT), Charsets.UTF_8) to o.optString("sha")
        }.getOrNull()
    }

    /** Write a file under private/. Returns (new sha, null) or (null, error | "conflict"). */
    suspend fun put(path: String, content: String, sha: String?, message: String): Pair<String?, String?> = withContext(Dispatchers.IO) {
        runCatching {
            val c = conn("https://api.github.com/repos/$PRIV/contents/private/$path", token, raw = false)
            c.requestMethod = "PUT"; c.doOutput = true
            c.setRequestProperty("Content-Type", "application/json")
            val body = JSONObject().put("message", message)
                .put("content", android.util.Base64.encodeToString(content.toByteArray(Charsets.UTF_8), android.util.Base64.NO_WRAP))
            if (sha != null) body.put("sha", sha)
            c.outputStream.use { it.write(body.toString().toByteArray()) }
            when (c.responseCode) {
                200, 201 -> JSONObject(c.inputStream.bufferedReader().use { it.readText() }).getJSONObject("content").optString("sha") to null
                409, 422 -> null to "conflict"
                403 -> null to "This key cannot write to the private repo"
                else -> null to "Could not save (${c.responseCode})"
            }
        }.getOrElse { null to "No connection" }
    }
}
