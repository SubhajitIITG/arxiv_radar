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
    primary = Color(0xFF2A49D6), onPrimary = Color.White, primaryContainer = Color(0xFFE6EAFC),
    background = Color(0xFFF5F6F3), surface = Color.White, surfaceVariant = Color(0xFFECEEE9),
    onBackground = Color(0xFF16181B), onSurface = Color(0xFF16181B), onSurfaceVariant = Color(0xFF4B5058),
    outline = Color(0xFFE2E4DF), secondaryContainer = Color(0xFFE6EAFC),
)
private val Dark: ColorScheme = darkColorScheme(
    primary = Color(0xFF93A6FF), onPrimary = Color(0xFF101215), primaryContainer = Color(0xFF1D2440),
    background = Color(0xFF101215), surface = Color(0xFF16191D), surfaceVariant = Color(0xFF1D2126),
    onBackground = Color(0xFFE9EBEE), onSurface = Color(0xFFE9EBEE), onSurfaceVariant = Color(0xFFB4B9C1),
    outline = Color(0xFF262A30), secondaryContainer = Color(0xFF1D2440),
)

@Composable
fun RadarTheme(content: @Composable () -> Unit) =
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)

fun areaColor(area: String): Color = when (area) {
    "flavor" -> Color(0xFF3A5BD9); "eft" -> Color(0xFF0F8B7A); "neutrino" -> Color(0xFFB7791F)
    "dm" -> Color(0xFF7C4DCC); "baryo" -> Color(0xFFC2414B); else -> Color(0xFF868B93)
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
    if (p.lite) p.authors.firstOrNull() ?: "" else if (p.authors.size <= 4) p.authors.joinToString(", ")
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
        else -> "Preprint"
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

// ---------------------------------------------------------------- paper card (list): kept minimal
@Composable
fun PaperCard(p: Paper, app: AppState, onOpen: (Paper) -> Unit) {
    val saved = app.library.has(p.key)
    Card(
        Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp).clickable { onOpen(p) },
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
    ) {
        Row(Modifier.padding(start = 14.dp, top = 12.dp, bottom = 12.dp, end = 4.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Dot(areaColor(p.area))
                    Text(
                        listOf(kindLabel(p), AREA_NAME[p.area] ?: p.area, p.tags.take(2).joinToString(" · ")).filter { it.isNotEmpty() }.joinToString("  ·  "),
                        fontSize = 12.sp, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false),
                    )
                    if (p.isMatch(app.repo.threshold)) Text("for you", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
                }
                Text(tex(p.title), style = MaterialTheme.typography.titleSmall.copy(fontSize = 16.sp, lineHeight = 21.sp), fontWeight = FontWeight.SemiBold,
                    maxLines = 3, overflow = TextOverflow.Ellipsis)
                Text(authorsLine(p) + if (p.cites > 0) "  ·  ${p.cites} cites" else "", color = Muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            IconButton(onClick = { app.library.toggle(p) }) {
                Icon(if (saved) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder, if (saved) "Saved" else "Save",
                    tint = if (saved) MaterialTheme.colorScheme.primary else Muted)
            }
        }
    }
}

fun kindLabel(p: Paper): String = when (p.kind) {
    Kind.PUBLISHED -> p.journalRef.ifEmpty { "Published" }
    Kind.CROSS -> "Cross-list (${p.primary})"
    Kind.PREPRINT -> "Preprint"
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
