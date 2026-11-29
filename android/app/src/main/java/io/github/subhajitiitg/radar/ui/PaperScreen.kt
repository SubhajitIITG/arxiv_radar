@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)

package io.github.subhajitiitg.radar.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import io.github.subhajitiitg.radar.data.Paper
import io.github.subhajitiitg.radar.data.Status
import io.github.subhajitiitg.radar.data.tex
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

@Composable
fun PaperScreen(app: AppState, nav: NavHostController, initial: Paper) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var p by remember { mutableStateOf(initial) }
    LaunchedEffect(initial.key) { p = app.repo.full(initial) }
    val saved = app.library.items[p.key]
    var note by remember(p.key) { mutableStateOf(saved?.note ?: "") }

    Column(Modifier.fillMaxSize()) {
        TopAppBar(
            title = { Text(if (p.arxiv.isNotEmpty()) p.arxiv else p.pub, fontSize = 16.sp) },
            navigationIcon = { IconButton(onClick = { nav.popBackStack() }) { Icon(Icons.Filled.ArrowBack, "Back") } },
            actions = {
                IconButton(onClick = { app.library.toggle(p) }) {
                    Icon(if (saved != null) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder, "Save",
                        tint = if (saved != null) MaterialTheme.colorScheme.primary else Muted)
                }
                IconButton(onClick = { shareText(ctx, tex(p.title), "${tex(p.title)}\n${p.absUrl}") }) { Icon(Icons.Filled.Share, "Share") }
            },
            colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
        )
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 16.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            TagRow(p, app.repo.threshold) { nav.openTopic(it) }
            Text(tex(p.title), style = MaterialTheme.typography.headlineSmall.copy(fontSize = 22.sp, lineHeight = 28.sp), fontWeight = FontWeight.SemiBold)
            Text(p.authors.joinToString(", "), color = Muted, fontSize = 14.sp)
            Text(listOf(fmtDay(p.date), if (p.cites > 0) "${p.cites} citations" else "", p.journalRef).filter { it.isNotEmpty() }.joinToString("  ·  "),
                color = Muted, fontSize = 13.sp)
            if (p.isMatch(app.repo.threshold) && p.why.isNotEmpty())
                Text("Matches your research: " + p.why.joinToString(" · "), color = MaterialTheme.colorScheme.primary, fontSize = 13.sp)

            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                p.pdfUrl?.let { url -> Button(onClick = { openUrl(ctx, url) }) { Text("PDF") } }
                OutlinedButton(onClick = { openUrl(ctx, p.absUrl) }) { Text(if (p.arxiv.isNotEmpty()) "arXiv" else "Journal") }
                if (p.doi.isNotEmpty() && p.arxiv.isNotEmpty()) OutlinedButton(onClick = { openUrl(ctx, "https://doi.org/${p.doi}") }) { Text("Journal") }
                OutlinedButton(onClick = { openUrl(ctx, askClaudeUrl(p)) }) { Text("Ask Claude") }
                OutlinedButton(onClick = { scope.launch { shareText(ctx, "BibTeX ${p.arxiv}", bibtex(p)) } }) { Text("Cite") }
            }

            SummaryBlock(app, p)

            if (p.aim.isNotEmpty() || p.result.isNotEmpty()) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                if (p.aim.isNotEmpty()) Labeled("AIM", tex(p.aim), maxLines = 20)
                if (p.result.isNotEmpty()) Labeled("RESULT", tex(p.result), maxLines = 20)
            }
            if (p.abstract.isNotEmpty()) {
                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                Text("ABSTRACT", color = Muted, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp)
                Text(tex(p.abstract), fontSize = 15.sp, lineHeight = 22.sp)
            } else if (p.lite) Text("Loading details…", color = Muted)

            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            Text("YOUR NOTE", color = Muted, fontSize = 11.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp)
            OutlinedTextField(
                value = note, onValueChange = { note = it; app.library.setNote(p, it) },
                placeholder = { Text("Thoughts, what to check, how it relates to your work…") },
                modifier = Modifier.fillMaxWidth().heightIn(min = 110.dp),
            )
            if (app.library.has(p.key)) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Status.entries.forEach { s ->
                        FilterChip(selected = app.library.items[p.key]?.status == s, onClick = { app.library.setStatus(p.key, s) }, label = { Text(s.label) })
                    }
                }
            } else Text("Writing a note saves the paper to your Library.", color = Muted, fontSize = 12.sp)
            Text(" ", Modifier.padding(bottom = 24.dp))
        }
    }
}

@Composable
private fun SummaryBlock(app: AppState, p: Paper) {
    val scope = rememberCoroutineScope()
    var s by remember(p.key) { mutableStateOf(app.ai.cachedSummary(p)) }
    var busy by remember(p.key) { mutableStateOf(false) }
    var err by remember(p.key) { mutableStateOf<String?>(null) }
    if (s == null && !busy) {
        androidx.compose.material3.FilledTonalButton(onClick = {
            if (!app.ai.ready) { app.message = "Add your free Gemini key in Settings to use Summarise"; return@FilledTonalButton }
            busy = true; err = null
            scope.launch {
                runCatching { app.ai.summarize(p, app.repo.profileThemes) }.onSuccess { s = it }.onFailure { err = it.message }
                busy = false
            }
        }) { Text("✦  Summarise with Gemini") }
        err?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
        return
    }
    androidx.compose.material3.Card(
        shape = androidx.compose.foundation.shape.RoundedCornerShape(18.dp),
        colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("SUMMARY · GEMINI", fontSize = 11.sp, letterSpacing = 1.2.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onPrimaryContainer)
            if (busy) androidx.compose.material3.LinearProgressIndicator(Modifier.fillMaxWidth())
            s?.let { sm ->
                Text(highlighted(sm.theme, sm.highlights), fontFamily = Serif, fontSize = 17.sp, lineHeight = 24.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                sm.keyPoints.forEach { k -> Text("•  " + k, fontSize = 14.sp, color = MaterialTheme.colorScheme.onPrimaryContainer) }
                if (sm.methods.isNotEmpty()) Text("Methods: " + sm.methods.joinToString(" · "), fontSize = 13.sp, color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.8f))
                if (sm.relevance.isNotBlank()) Text("For you: " + sm.relevance, fontSize = 13.sp, fontWeight = FontWeight.Medium, color = MaterialTheme.colorScheme.onPrimaryContainer)
            }
        }
    }
}

/** Theme sentence with the key phrases in bold. */
private fun highlighted(text: String, phrases: List<String>) = androidx.compose.ui.text.buildAnnotatedString {
    val marks = phrases.filter { it.length >= 3 }.mapNotNull { ph -> text.indexOf(ph, ignoreCase = true).takeIf { it >= 0 }?.let { it until it + ph.length } }
        .sortedBy { it.first }
    var i = 0
    for (r in marks) {
        if (r.first < i) continue
        append(text.substring(i, r.first))
        pushStyle(androidx.compose.ui.text.SpanStyle(fontWeight = FontWeight.Bold, background = androidx.compose.ui.graphics.Color(0x33FFD54F)))
        append(text.substring(r.first, r.last + 1)); pop()
        i = r.last + 1
    }
    append(text.substring(i))
}

/** Official BibTeX from INSPIRE, or one built from the arXiv / journal metadata. */
suspend fun bibtex(p: Paper): String = withContext(Dispatchers.IO) {
    val q = if (p.arxiv.isNotEmpty()) "arxiv:${p.arxiv}" else "doi:\"${p.doi}\""
    runCatching {
        val c = URL("https://inspirehep.net/api/literature?format=bibtex&q=" + URLEncoder.encode(q, "UTF-8")).openConnection() as HttpURLConnection
        c.connectTimeout = 10000; c.readTimeout = 15000
        c.inputStream.bufferedReader().use { it.readText() }.trim().takeIf { it.startsWith("@") }
    }.getOrNull() ?: buildString {
        val key = p.texkey.ifEmpty { if (p.arxiv.isNotEmpty()) "arXiv:${p.arxiv}" else "doi:${p.doi}" }
        append("@article{$key,\n    author = \"${p.authors.joinToString(" and ")}\",\n    title = \"{${p.title}}\",\n")
        if (p.arxiv.isNotEmpty()) append("    eprint = \"${p.arxiv}\",\n    archivePrefix = \"arXiv\",\n    primaryClass = \"${p.primary}\",\n")
        if (p.doi.isNotEmpty()) append("    doi = \"${p.doi}\",\n")
        if (p.journalRef.isNotEmpty()) append("    note = \"${p.journalRef}\",\n")
        append("    year = \"${p.date.take(4)}\"\n}")
    }
}
