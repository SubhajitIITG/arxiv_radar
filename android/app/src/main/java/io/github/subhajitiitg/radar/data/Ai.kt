package io.github.subhajitiitg.radar.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class Summary(val theme: String, val highlights: List<String>, val keyPoints: List<String>, val methods: List<String>, val relevance: String)
data class Pick(val key: String, val why: String)
data class Brief(val overview: String, val picks: List<Pick>)

class AiException(msg: String) : Exception(msg)

/**
 * Gemini (free Google AI Studio key) for paper summaries and daily briefings.
 * The key and results are stored only in the app's private storage on this phone.
 */
class Ai(ctx: Context) {
    private val prefs = ctx.getSharedPreferences("ai", Context.MODE_PRIVATE)
    private val cache = ctx.getSharedPreferences("ai_cache", Context.MODE_PRIVATE)
    private val base = "https://generativelanguage.googleapis.com/v1beta/"

    var key: String
        get() = prefs.getString("gemini_key", "") ?: ""
        set(v) { prefs.edit().putString("gemini_key", v.trim()).putString("gemini_model", "").apply() }
    private var model: String
        get() = prefs.getString("gemini_model", "") ?: ""
        set(v) = prefs.edit().putString("gemini_model", v).apply()
    var usePro: Boolean
        get() = prefs.getBoolean("gemini_pro", false)
        set(v) { prefs.edit().putBoolean("gemini_pro", v).putString("gemini_model", "").apply() }
    val ready get() = key.isNotEmpty()
    val modelName get() = model

    private suspend fun http(method: String, path: String, body: JSONObject? = null): JSONObject = withContext(Dispatchers.IO) {
        if (key.isEmpty()) throw AiException("Add your free Gemini key in Settings first.")
        val c = URL(base + path).openConnection() as HttpURLConnection
        c.requestMethod = method
        c.connectTimeout = 20000; c.readTimeout = 120000
        c.setRequestProperty("x-goog-api-key", key)
        c.setRequestProperty("Content-Type", "application/json")
        if (body != null) { c.doOutput = true; c.outputStream.use { it.write(body.toString().toByteArray()) } }
        val code = try { c.responseCode } catch (e: Exception) { throw AiException("No connection to Gemini. Check your internet.") }
        val text = (if (code in 200..299) c.inputStream else c.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
        if (code !in 200..299) {
            val msg = runCatching { JSONObject(text).getJSONObject("error").optString("message") }.getOrDefault("")
            if (code == 404) model = ""
            throw AiException(when (code) {
                400 -> if (msg.contains("API key", true)) "Your Gemini key was rejected. Check it in Settings." else "Gemini error: $msg"
                403 -> "This key isn't allowed to use the model ($msg)."
                429 -> "Free-tier limit reached. Wait a minute and try again."
                else -> "Gemini error $code: $msg"
            })
        }
        JSONObject(text)
    }

    /** Pick the newest regular "flash" model (free tier), like the website does. */
    suspend fun pickModel(): String {
        if (model.isNotEmpty()) return model
        val arr = http("GET", "models?pageSize=200").optJSONArray("models") ?: JSONArray()
        val names = (0 until arr.length()).map { arr.getJSONObject(it) }
            .filter { m -> (m.optJSONArray("supportedGenerationMethods")?.let { a -> (0 until a.length()).any { a.optString(it) == "generateContent" } } ?: false) }
            .map { it.optString("name").removePrefix("models/") }
        fun ver(n: String) = Regex("gemini-(\\d+(?:\\.\\d+)?)").find(n)?.groupValues?.get(1)?.toDoubleOrNull() ?: 0.0
        fun best(f: String) = names.filter { Regex("^gemini-[\\d.]+-$f(-\\d{3})?$").matches(it) }.sortedWith(compareByDescending<String> { ver(it) }.thenBy { it.length }).firstOrNull()
        model = (if (usePro) best("pro") else null) ?: best("flash") ?: names.firstOrNull { it.contains("flash") && !Regex("lite|image|tts|live|audio").containsMatchIn(it) } ?: "gemini-2.5-flash"
        return model
    }

    private suspend fun generate(system: String, user: String, schema: JSONObject): JSONObject {
        val body = JSONObject()
            .put("systemInstruction", JSONObject().put("parts", JSONArray().put(JSONObject().put("text", system))))
            .put("contents", JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(JSONObject().put("text", user)))))
            .put("generationConfig", JSONObject().put("responseMimeType", "application/json").put("responseSchema", schema))
        val r = callWithFallback(body)
        val parts = r.optJSONArray("candidates")?.optJSONObject(0)?.optJSONObject("content")?.optJSONArray("parts")
            ?: throw AiException("No answer from Gemini.")
        val text = (0 until parts.length()).joinToString("") { parts.getJSONObject(it).optString("text") }
        return runCatching { JSONObject(text) }.getOrElse { JSONObject(text.substring(text.indexOf('{'), text.lastIndexOf('}') + 1)) }
    }

    /** Free tier is often busy (503) or briefly rate-limited (429): retry, then try other free flash models. */
    private suspend fun callWithFallback(body: JSONObject): JSONObject {
        val first = pickModel()
        var last: AiException? = null
        for (m in listOf(first, "gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite").distinct()) {
            for (wait in listOf(0L, 2500L, 6000L)) {
                if (wait > 0) kotlinx.coroutines.delay(wait)
                try { return http("POST", "models/$m:generateContent", body) } catch (e: AiException) {
                    last = e
                    val busy = e.message?.let { it.contains("limit") || it.contains("503") || it.contains("500") || it.contains("overloaded", true) } ?: false
                    if (e.message?.contains("404") == true || e.message?.contains("not found", true) == true) break
                    if (!busy) throw e
                }
            }
        }
        val lm = last?.message ?: ""
        throw AiException(if (lm.contains("limit")) lm else "Gemini is overloaded right now (free tier). Try again in a minute.")
    }

    suspend fun test(): String {
        val m = pickModel()
        val r = callWithFallback(JSONObject().put("contents",
            JSONArray().put(JSONObject().put("role", "user").put("parts", JSONArray().put(JSONObject().put("text", "Reply with the single word: ok"))))))
        val t = r.optJSONArray("candidates")?.optJSONObject(0)?.optJSONObject("content")?.optJSONArray("parts")?.optJSONObject(0)?.optString("text")?.trim() ?: ""
        return "Key works · $m · replied “${t.take(20)}”"
    }

    private fun system(themes: List<String>) =
        "You are a research assistant for a high-energy physics PhD student working on ${themes.joinToString("; ").ifEmpty { "BSM physics with effective field theories" }}. " +
            "Write for an expert: precise, compact, no hype. Use plain Unicode for symbols (→, μ, τ, ν, ℓ), no LaTeX. Never invent numbers not in the text."

    private fun str() = JSONObject().put("type", "STRING")
    private fun arr() = JSONObject().put("type", "ARRAY").put("items", str())

    fun cachedSummary(p: Paper): Summary? = cache.getString("s:" + p.key, null)?.let { parseSummary(JSONObject(it)) }

    suspend fun summarize(p: Paper, themes: List<String>): Summary {
        val schema = JSONObject().put("type", "OBJECT")
            .put("properties", JSONObject().put("theme", str()).put("highlights", arr()).put("key_points", arr()).put("methods", arr()).put("relevance", str()))
            .put("required", JSONArray(listOf("theme", "highlights", "key_points", "methods", "relevance")))
        val user = "Summarise this paper: theme = 1-2 sentences with the main claim; highlights = 2-4 exact short phrases from theme or key_points; " +
            "key_points = 3-4 concrete findings; methods = short labels; relevance = one sentence linking it to my research themes (empty if none).\n\n" +
            "Title: ${p.title}\nAuthors: ${p.authors.take(10).joinToString(", ")}\n" + (if (p.arxiv.isNotEmpty()) "arXiv: ${p.arxiv}\n" else "") +
            (if (p.journalRef.isNotEmpty()) "Published: ${p.journalRef}\n" else "") + "Abstract: ${p.abstract.ifEmpty { "(not available)" }}"
        val o = generate(system(themes), user, schema)
        cache.edit().putString("s:" + p.key, o.toString()).apply()
        return parseSummary(o)
    }

    private fun parseSummary(o: JSONObject): Summary {
        fun l(k: String) = o.optJSONArray(k)?.let { a -> (0 until a.length()).map { a.optString(it) } } ?: emptyList()
        return Summary(o.optString("theme"), l("highlights"), l("key_points"), l("methods"), o.optString("relevance"))
    }

    fun cachedBrief(day: String): Brief? = cache.getString("b:$day", null)?.let { parseBrief(JSONObject(it)) }

    suspend fun brief(day: String, papers: List<Paper>, themes: List<String>): Brief {
        val schema = JSONObject().put("type", "OBJECT")
            .put("properties", JSONObject().put("overview", str()).put("picks", JSONObject().put("type", "ARRAY").put("items",
                JSONObject().put("type", "OBJECT").put("properties", JSONObject().put("key", str()).put("why", str())).put("required", JSONArray(listOf("key", "why"))))))
            .put("required", JSONArray(listOf("overview", "picks")))
        val list = papers.take(60).joinToString("\n") { p ->
            "[${p.key}] ${p.title} | ${p.tags.joinToString(", ")} | match ${"%.1f".format(p.match)}\n  ${p.result.ifEmpty { p.aim }.take(260)}"
        }
        val user = "Morning briefing for the arXiv papers of $day. overview = 3-5 sentences on the main threads; picks = up to 5 papers to read first " +
            "(use the ids in brackets as key), favouring papers that match my research, one sentence each.\n\n$list"
        val o = generate(system(themes), user, schema)
        cache.edit().putString("b:$day", o.toString()).apply()
        return parseBrief(o)
    }

    private fun parseBrief(o: JSONObject): Brief {
        val a = o.optJSONArray("picks") ?: JSONArray()
        return Brief(o.optString("overview"), (0 until a.length()).map { a.getJSONObject(it).let { x -> Pick(x.optString("key"), x.optString("why")) } })
    }
}
