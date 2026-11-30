package io.github.subhajitiitg.radar.ui

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.widget.Toast
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.subhajitiitg.radar.data.AREA_NAME
import io.github.subhajitiitg.radar.data.Kind
import io.github.subhajitiitg.radar.data.Paper
import io.github.subhajitiitg.radar.data.tex
import java.time.LocalDate
import java.time.format.DateTimeFormatter

// ---------------------------------------------------------------- theme
private val Light: ColorScheme = lightColorScheme(
    primary = Color(0xFF3346C8), onPrimary = Color.White, primaryContainer = Color(0xFFE4E8FD), onPrimaryContainer = Color(0xFF1B2A8F),
    background = Color(0xFFF4F4F1), surface = Color(0xFFFFFFFF), surfaceVariant = Color(0xFFECECE8),
    onBackground = Color(0xFF14161A), onSurface = Color(0xFF14161A), onSurfaceVariant = Color(0xFF5C616B),
    outline = Color(0xFFE3E3DE), secondaryContainer = Color(0xFFE4E8FD), onSecondaryContainer = Color(0xFF1B2A8F),
)
private val Dark: ColorScheme = darkColorScheme(
    primary = Color(0xFFAAB6FF), onPrimary = Color(0xFF0E1116), primaryContainer = Color(0xFF232B52), onPrimaryContainer = Color(0xFFDDE2FF),
    background = Color(0xFF0E1116), surface = Color(0xFF171B22), surfaceVariant = Color(0xFF1F242D),
    onBackground = Color(0xFFECEEF2), onSurface = Color(0xFFECEEF2), onSurfaceVariant = Color(0xFF9AA2B1),
    outline = Color(0xFF262C36), secondaryContainer = Color(0xFF232B52), onSecondaryContainer = Color(0xFFDDE2FF),
)
/** LaTeX look: Computer Modern (CMU Serif, SIL OFL) for all text, CMU Typewriter for tags and ids. */
val Serif = androidx.compose.ui.text.font.FontFamily(
    androidx.compose.ui.text.font.Font(io.github.subhajitiitg.radar.R.font.cmu_serif_regular, FontWeight.Normal),
    androidx.compose.ui.text.font.Font(io.github.subhajitiitg.radar.R.font.cmu_serif_italic, FontWeight.Normal, androidx.compose.ui.text.font.FontStyle.Italic),
    androidx.compose.ui.text.font.Font(io.github.subhajitiitg.radar.R.font.cmu_serif_bold, FontWeight.Bold),
    androidx.compose.ui.text.font.Font(io.github.subhajitiitg.radar.R.font.cmu_serif_bold_italic, FontWeight.Bold, androidx.compose.ui.text.font.FontStyle.Italic),
)
val Mono = androidx.compose.ui.text.font.FontFamily(androidx.compose.ui.text.font.Font(io.github.subhajitiitg.radar.R.font.cmu_typewriter))
private val Type = androidx.compose.material3.Typography().let { t ->
    fun androidx.compose.ui.text.TextStyle.cm() = copy(fontFamily = Serif)
    t.copy(
        displayLarge = t.displayLarge.cm(), displayMedium = t.displayMedium.cm(), displaySmall = t.displaySmall.cm(),
        headlineLarge = t.headlineLarge.cm(), headlineMedium = t.headlineMedium.cm(),
        headlineSmall = t.headlineSmall.copy(fontFamily = Serif, fontWeight = FontWeight.Bold, fontSize = 26.sp, lineHeight = 32.sp),
        titleLarge = t.titleLarge.copy(fontFamily = Serif, fontWeight = FontWeight.Bold), titleMedium = t.titleMedium.cm(), titleSmall = t.titleSmall.cm(),
        bodyLarge = t.bodyLarge.cm(), bodyMedium = t.bodyMedium.cm(), bodySmall = t.bodySmall.cm(),
        labelLarge = t.labelLarge.cm(), labelMedium = t.labelMedium.cm(), labelSmall = t.labelSmall.cm(),
    )
}

@Composable
fun RadarTheme(content: @Composable () -> Unit) =
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, typography = Type, content = content)

fun areaColor(area: String): Color = when (area) {
    "flavor" -> Color(0xFF4F6BE8); "eft" -> Color(0xFF14A08C); "neutrino" -> Color(0xFFD08B1E); "collider" -> Color(0xFFD9651F)
    "cosmo", "dm", "baryo" -> Color(0xFF8C5CE0); "ml" -> Color(0xFFD6337A); else -> Color(0xFF868B93)
}

val Muted @Composable get() = MaterialTheme.colorScheme.onSurfaceVariant

// ---------------------------------------------------------------- helpers
fun openUrl(ctx: Context, url: String) {
    try { ctx.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
    catch (_: Exception) { Toast.makeText(ctx, "No app can open this link", Toast.LENGTH_SHORT).show() }
}

fun shareText(ctx: Context, subject: String, text: String) {
    val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_SUBJECT, subject).putExtra(Intent.EXTRA_TEXT, text)
    ctx.startActivity(Intent.createChooser(i, subject).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
}

/** claude.ai with the paper prefilled: works with any Claude account (free or paid). */
fun askClaudeUrl(p: Paper): String {
    val prompt = buildString {
        // the arXiv number leads the message so claude.ai names the chat after it
        if (p.arxiv.isNotEmpty()) append("arXiv:${p.arxiv} · ${p.title.replace(Regex("\\s+"), " ").take(80)}\n(Please title this chat \"arXiv:${p.arxiv}\".)\n\n")
        append("Help me understand this physics paper. Give its main theme, the key results (with numbers where available), ")
        append("the methods/frameworks used, and open questions it raises.\n\n")
        append("Title: ${p.title}\n")
        if (p.authors.isNotEmpty()) append("Authors: ${p.authors.take(10).joinToString(", ")}\n")
        if (p.arxiv.isNotEmpty()) append("arXiv: https://arxiv.org/abs/${p.arxiv}\n")
        if (p.journalRef.isNotEmpty()) append("Published: ${p.journalRef}\n")
        if (p.abstract.isNotEmpty()) append("Abstract: ${p.abstract}")
    }
    return "https://claude.ai/new?q=" + Uri.encode(prompt.take(6000))
}

private val DAY = DateTimeFormatter.ofPattern("EEE d MMM yyyy")
fun fmtDay(d: String): String = runCatching { LocalDate.parse(d).format(DAY) }.getOrDefault(d)

fun authorsLine(p: Paper): String =
    if (p.lite && p.authors.size == 1) p.authors.first() else if (p.authors.size <= 4) p.authors.joinToString(", ")
    else p.authors.take(3).joinToString(", ") + " +" + (p.authors.size - 3)

// ---------------------------------------------------------------- small pieces
@Composable
fun Dot(color: Color, size: Int = 8) = Box(Modifier.size(size.dp).clip(CircleShape).background(color))

@Composable
fun Pill(text: String, fg: Color, bg: Color, border: Color? = null, bold: Boolean = false, onClick: (() -> Unit)? = null) {
    var m = Modifier.clip(RoundedCornerShape(6.dp)).background(bg)
    if (border != null) m = m.border(1.dp, border, RoundedCornerShape(6.dp))
    if (onClick != null) m = m.clickable { onClick() }
    Text(text, m.padding(horizontal = 7.dp, vertical = 2.dp), color = fg, fontSize = 11.sp,
        fontWeight = if (bold) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
}

@Composable
fun KindPill(p: Paper) {
    val (fg, bg) = when (p.kind) {
        Kind.PUBLISHED -> Color(0xFF1D8A5A) to Color(0x1A1D8A5A)
        Kind.CROSS -> Color(0xFFA15C00) to Color(0x1AD98A06)
        Kind.PREPRINT -> Muted to MaterialTheme.colorScheme.surfaceVariant
    }
    val label = when (p.kind) {
        Kind.CROSS -> "Cross-list · ${p.primary}"
        Kind.PUBLISHED -> if (p.journalRef.isNotEmpty()) p.journalRef else "Published"
        else -> if (p.primary.isNotEmpty()) "Preprint · ${p.primary}" else "Preprint"
    }
    Pill(label.uppercase().takeIf { p.kind != Kind.PUBLISHED } ?: label, fg, bg, bold = true)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun TagRow(p: Paper, threshold: Double, onTag: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        KindPill(p)
        val c = areaColor(p.area)
        Pill(AREA_NAME[p.area] ?: p.area, c, c.copy(alpha = 0.12f), bold = true)
        p.tags.take(5).forEach { t -> Pill(t, Muted, Color.Transparent, border = MaterialTheme.colorScheme.outline, onClick = { onTag(t) }) }
        if (p.isMatch(threshold)) Pill("for you ${"%.1f".format(p.match)}", MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.primaryContainer, bold = true)
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun <T> ChipRow(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { (v, label) -> FilterChip(selected = v == selected, onClick = { onSelect(v) }, label = { Text(label) }) }
    }
}

// ---------------------------------------------------------------- paper card (list): calm and minimal
@Composable
fun PaperCard(p: Paper, app: AppState, onOpen: (Paper) -> Unit) {
    val saved = app.library.has(p.key)
    val mine = p.isMatch(app.repo.threshold)
    Card(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 5.dp).clip(RoundedCornerShape(18.dp)).clickable { onOpen(p) },
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
    ) {
        Column(Modifier.padding(start = 16.dp, end = 6.dp, top = 14.dp, bottom = 14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Dot(areaColor(p.area), 7)
                Spacer(Modifier.width(7.dp))
                Text(
                    listOf(kindLabel(p), AREA_NAME[p.area] ?: p.area).joinToString("  ·  ").uppercase(),
                    fontSize = 10.5.sp, letterSpacing = 0.8.sp, fontWeight = FontWeight.Medium, color = Muted,
                    maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f),
                )
                if (mine) Text("FOR YOU", Modifier.clip(RoundedCornerShape(50)).background(MaterialTheme.colorScheme.primaryContainer).padding(horizontal = 8.dp, vertical = 2.dp),
                    color = MaterialTheme.colorScheme.onPrimaryContainer, fontSize = 9.5.sp, letterSpacing = 0.8.sp, fontWeight = FontWeight.SemiBold)
                Spacer(Modifier.width(4.dp))
                IconButton(onClick = { app.library.toggle(p) }, modifier = Modifier.size(32.dp)) {
                    Icon(if (saved) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder, if (saved) "Saved" else "Save",
                        tint = if (saved) MaterialTheme.colorScheme.primary else Muted.copy(alpha = 0.7f), modifier = Modifier.size(19.dp))
                }
            }
            Spacer(Modifier.height(6.dp))
            Text(tex(p.title), Modifier.padding(end = 10.dp), fontFamily = Serif, fontSize = 17.5.sp, lineHeight = 23.sp, fontWeight = FontWeight.Medium,
                maxLines = 3, overflow = TextOverflow.Ellipsis, color = MaterialTheme.colorScheme.onSurface)
            Spacer(Modifier.height(6.dp))
            Text(
                listOf(authorsLine(p), p.tags.take(2).joinToString(" · "), if (p.cites > 0) "${p.cites} cites" else "").filter { it.isNotEmpty() }.joinToString("   ·   "),
                Modifier.padding(end = 10.dp), color = Muted, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

/** Single-choice row of soft pills (horizontally scrollable). */
@Composable
fun <T> PillRow(options: List<Pair<T, String>>, selected: T, dots: Map<T, Color> = emptyMap(), onSelect: (T) -> Unit) {
    androidx.compose.foundation.lazy.LazyRow(
        contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(options.size) { i ->
            val (v, label) = options[i]
            val on = v == selected
            Row(
                Modifier.clip(RoundedCornerShape(50))
                    .background(if (on) MaterialTheme.colorScheme.onBackground else MaterialTheme.colorScheme.surface)
                    .clickable { onSelect(v) }.padding(horizontal = 14.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                dots[v]?.let { Dot(it, 7); Spacer(Modifier.width(6.dp)) }
                Text(label, fontSize = 13.5.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (on) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onSurface)
            }
        }
    }
}

/** Compact segmented control with counts. */
@Composable
fun <T> Segmented(options: List<Triple<T, String, Int>>, selected: T, onSelect: (T) -> Unit) {
    Row(
        Modifier.padding(horizontal = 16.dp).clip(RoundedCornerShape(12.dp)).background(MaterialTheme.colorScheme.surfaceVariant).padding(3.dp),
    ) {
        options.forEach { (v, label, n) ->
            val on = v == selected
            Row(
                Modifier.weight(1f).clip(RoundedCornerShape(9.dp))
                    .background(if (on) MaterialTheme.colorScheme.surface else Color.Transparent)
                    .clickable { onSelect(v) }.padding(vertical = 7.dp),
                horizontalArrangement = Arrangement.Center, verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(label, fontSize = 12.5.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1,
                    color = if (on) MaterialTheme.colorScheme.onSurface else Muted)
                Text(" $n", fontSize = 12.sp, color = Muted, maxLines = 1)
            }
        }
    }
}

/** Screen header: small kicker, serif title, optional subtitle and actions; sits right under the status bar. */
@Composable
fun ScreenHeader(kicker: String, title: String, subtitle: String = "", actions: @Composable () -> Unit = {}) {
    Row(
        Modifier.fillMaxWidth().statusBarsPadding().padding(start = 20.dp, end = 8.dp, top = 6.dp, bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            Text(kicker.uppercase(), fontSize = 11.sp, letterSpacing = 1.4.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
            Text(title, style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.onBackground, maxLines = 1, overflow = TextOverflow.Ellipsis)
            if (subtitle.isNotEmpty()) Text(subtitle, fontSize = 12.5.sp, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        actions()
    }
}

fun kindLabel(p: Paper): String = when (p.kind) {
    Kind.PUBLISHED -> p.pub.ifEmpty { "Published" }
    Kind.CROSS -> "Cross-list · ${p.primary}"
    Kind.PREPRINT -> if (p.primary.isNotEmpty()) "Preprint · ${p.primary}" else "Preprint"
}

@Composable
fun Labeled(label: String, text: String, maxLines: Int = 4) {
    Row {
        Text(label, Modifier.width(56.dp).padding(top = 2.dp), color = Muted, fontSize = 10.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.6.sp)
        Text(text, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurface, maxLines = maxLines, overflow = TextOverflow.Ellipsis)
    }
}

/** Compact one-line row for long ranges (yearly index). */
@Composable
fun BriefRow(p: Paper, onOpen: (Paper) -> Unit) {
    Column(Modifier.fillMaxWidth().clickable { onOpen(p) }.padding(horizontal = 16.dp, vertical = 10.dp)) {
        Text(tex(p.title), fontWeight = FontWeight.Medium, fontSize = 15.sp)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Dot(areaColor(p.area), 7)
            Text(listOf(p.date, authorsLine(p), if (p.cites > 0) "${p.cites} cites" else "", p.tags.take(3).joinToString(" · ")).filter { it.isNotEmpty() }.joinToString("  ·  "),
                color = Muted, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
fun Empty(text: String) = Box(Modifier.fillMaxWidth().padding(40.dp), contentAlignment = Alignment.Center) { Text(text, color = Muted) }

@Composable
fun SectionTitle(text: String, extra: String = "") {
    Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Text(text.uppercase(), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, letterSpacing = 0.8.sp)
        Spacer(Modifier.width(8.dp))
        Text(extra, color = Muted, fontSize = 12.sp)
    }
}
