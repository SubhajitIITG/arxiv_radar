@file:OptIn(ExperimentalLayoutApi::class)

package io.github.subhajitiitg.radar.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import io.github.subhajitiitg.radar.data.AREAS
import io.github.subhajitiitg.radar.data.AREA_NAME
import io.github.subhajitiitg.radar.data.CONF_STATUS
import io.github.subhajitiitg.radar.data.Conference
import io.github.subhajitiitg.radar.data.Job
import kotlinx.coroutines.launch

private val Good = Color(0xFF7FF0A8)
private val Bad = Color(0xFFFF6B6B)
private val GROUP_NAME = mapOf("open" to "Deadlines still open", "unknown" to "Deadline not stated on the website", "passed" to "Deadlines passed")
private val GROUP_ORDER = mapOf("open" to 0, "unknown" to 1, "passed" to 2)

/** Owner only: upcoming INSPIRE conferences, open deadlines first, with your plans and notes. */
@Composable
fun ConferencesScreen(app: AppState, nav: NavHostController) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val confs = app.confs
    var loading by remember { mutableStateOf(confs.list.isEmpty()) }
    var view by rememberSaveable { mutableStateOf("mine") }
    var area by rememberSaveable { mutableStateOf("") }
    var hidePast by rememberSaveable { mutableStateOf(false) }
    var noteFor by remember { mutableStateOf<Pair<Conference?, String>?>(null) }
    var keyRefused by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        var ok = confs.load()
        if (!ok && app.healOwnerKey()) ok = confs.load()
        if (ok) app.confsTick++
        keyRefused = !ok && app.repo.owner.rejected
        loading = false
    }
    val tick = app.confsTick
    val upcoming = remember(tick) { confs.list.filter { !it.isOver } }
    val planned = remember(tick) {
        confs.track.keys().asSequence().filter { confs.status(it).isNotEmpty() || confs.note(it).isNotEmpty() }.toList()
            .sortedBy { id -> confs.list.firstOrNull { it.id == id }?.opening ?: confs.track.optJSONObject(id)?.optJSONObject("snap")?.optString("opening").orEmpty().ifEmpty { "9999" } }
    }
    val base = if (view == "mine") upcoming.filter { it.mine } else upcoming
    val list = base.filter { (area.isEmpty() || area in it.areas) && (!hidePast || it.state != "passed") }
        .sortedWith(compareBy<Conference>({ GROUP_ORDER[it.state] ?: 1 }, { it.opening.ifEmpty { "9999" } }))
    val nPast = base.count { (area.isEmpty() || area in it.areas) && it.state == "passed" }
    val dueSoon = upcoming.filter { it.mine && it.nextDeadline.isNotEmpty() && (it.daysTo(it.nextDeadline) ?: 99) <= 14 }.sortedBy { it.nextDeadline }

    fun edit(c: Conference?, id: String, status: String? = null, note: String? = null) = scope.launch {
        val err = confs.edit(c, id, status, note); app.confsTick++
        app.message = err ?: if (status != null) "Saved" else "Note saved"
    }

    Column(Modifier.fillMaxSize()) {
        ScreenHeader("INSPIRE-HEP conferences", "Conferences", if (confs.updated.isNotEmpty()) "updated ${confs.updated}" else "")
        Segmented(listOf(Triple("mine", "My areas", upcoming.count { it.mine }), Triple("all", "All", upcoming.size), Triple("plans", "Mine ★", planned.size)), view) { view = it }
        if (!loading && confs.updated.isNotEmpty() && (confs.ageHours > 12 || confs.failed.isNotEmpty())) {
            val h = confs.ageHours
            val msg = buildString {
                if (h > 12) append("This conference list has not been refreshed for ${if (h > 48) "${h / 24} days" else "$h hours"}. The automatic update is probably missing its key: on GitHub open arxiv_radar → Settings → Secrets and variables → Actions and check LIBRARY_TOKEN.")
                if (confs.failed.isNotEmpty()) { if (isNotEmpty()) append("\n\n"); append("Not reachable at the last update (previous list shown): " + confs.failed.joinToString("; ")) }
            }
            Text("⚠ $msg", color = Color(0xFFFF8A4C), fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        }
        Spacer(Modifier.height(8.dp))
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth().padding(16.dp))
        if (view == "plans") {
            LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
                if (planned.isEmpty() && !loading) item { Empty(if (keyRefused) "GitHub no longer accepts the owner key saved in this app. Open Settings, log out under Owner login, then log in with a new key." else "Mark conferences as Interested, Abstract sent, Talk accepted, Registered or Attended: they are listed here by date.") }
                items(planned, key = { it }) { id ->
                    val c = confs.list.firstOrNull { it.id == id }
                    if (c != null) ConfCard(c, confs.status(id), confs.note(id), { edit(c, id, status = it) }, { noteFor = c to id }, { openUrl(ctx, it) })
                    else {
                        val s = confs.track.optJSONObject(id)?.optJSONObject("snap")
                        Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surface).padding(14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            Text("no longer listed" + (s?.optString("opening")?.takeIf { it.isNotEmpty() }?.let { " · ${fmtDay(it)}" } ?: ""), fontSize = 12.sp, color = Muted)
                            Text(s?.optString("title") ?: id, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, modifier = Modifier.clickable { s?.optString("url")?.takeIf { it.isNotEmpty() }?.let { openUrl(ctx, it) } })
                            if (confs.note(id).isNotEmpty()) Text("Note: ${confs.note(id)}", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.primary)
                            StatusRow(confs.status(id)) { edit(null, id, status = it) }
                        }
                    }
                }
            }
        } else {
            PillRow(listOf("" to "All areas") + AREAS.map { it to (AREA_NAME[it] ?: it) }, area, dots = AREAS.associateWith { areaColor(it) }) { area = it }
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Hide passed deadlines" + if (nPast > 0) " ($nPast)" else "", fontSize = 13.sp, color = Muted, modifier = Modifier.weight(1f))
                Switch(checked = hidePast, onCheckedChange = { hidePast = it })
            }
            LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
                if (dueSoon.isNotEmpty() && area.isEmpty()) {
                    item { SectionTitle("Deadlines within 14 days", "${dueSoon.size} in your areas") }
                    items(dueSoon, key = { "soon-" + it.id }) { c ->
                        Row(Modifier.fillMaxWidth().clickable { openUrl(ctx, c.url.ifEmpty { c.inspire }) }.padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                            val d = c.daysTo(c.nextDeadline) ?: 0
                            Text(if (d == 0L) "today" else if (d == 1L) "1 day" else "$d days", color = Bad, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.width(64.dp))
                            Text(c.title, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                        }
                    }
                }
                if (list.isEmpty() && !loading) item { Empty(if (keyRefused) "GitHub no longer accepts the owner key saved in this app. Open Settings, log out under Owner login, then log in with a new key." else "No conferences here.") }
                var last = ""
                list.forEach { c ->
                    if (c.state != last) {
                        val g = c.state
                        item(key = "g-$g") { SectionTitle(GROUP_NAME[g] ?: g, "${list.count { it.state == g }}") }
                        last = g
                    }
                    item(key = c.id) { ConfCard(c, confs.status(c.id), confs.note(c.id), { edit(c, c.id, status = it) }, { noteFor = c to c.id }, { openUrl(ctx, it) }) }
                }
                item { Text("Deadlines are read from each conference website: check the website before relying on them.", fontSize = 12.sp, color = Muted, modifier = Modifier.padding(16.dp)) }
            }
        }
    }
    noteFor?.let { (c, id) ->
        var text by remember(id) { mutableStateOf(confs.note(id)) }
        AlertDialog(onDismissRequest = { noteFor = null },
            title = { Text("Notes") },
            text = { OutlinedTextField(text, { text = it }, minLines = 4, modifier = Modifier.fillMaxWidth(), placeholder = { Text("Abstract deadline, fee, visa, travel grant…") }) },
            confirmButton = { TextButton(onClick = { edit(c, id, note = text); noteFor = null }) { Text("Save") } },
            dismissButton = { TextButton(onClick = { noteFor = null }) { Text("Cancel") } })
    }
}

private fun dateRange(c: Conference): String {
    if (c.opening.isEmpty()) return "dates not given"
    val a = fmtDay(c.opening)
    return if (c.closing.isEmpty() || c.closing == c.opening) a else "$a – ${fmtDay(c.closing)}"
}

private fun leftText(d: Long?) = when (d) { null -> ""; 0L -> "today"; 1L -> "1 day left"; else -> "$d days left" }

/** Deadline tags: green while open, red when within 14 days, struck through once passed. */
@Composable
private fun DeadlineTags(c: Conference) {
    val tags = mutableListOf<Pair<String, String>>() // text to kind (ok, soon, past, unk)
    val today = java.time.LocalDate.now().toString()
    if (c.abstractDl.isNotEmpty()) {
        if (c.abstractDl >= today && c.abstractState != "closed") { val d = c.daysTo(c.abstractDl); tags += "Abstracts due ${fmtDay(c.abstractDl)} · ${leftText(d)}" to if ((d ?: 99) <= 14) "soon" else "ok" }
        else tags += "Abstract deadline passed" to "past"
    } else when (c.abstractState) {
        "closed" -> tags += "Abstract submission closed" to "past"
        "open" -> tags += "Call for abstracts open" to "ok"
        "soon" -> tags += "Call for abstracts opens soon" to "ok"
    }
    if (c.registrationDl.isNotEmpty()) {
        if (c.registrationOpen) { val d = c.daysTo(c.registrationDl); tags += "Registration until ${fmtDay(c.registrationDl)} · ${leftText(d)}" to if ((d ?: 99) <= 14) "soon" else "ok" }
        else tags += "Registration closed" to "past"
    }
    if (tags.isEmpty()) tags += "Deadline not stated · check the website" to "unk"
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        tags.forEach { (t, k) ->
            val col = when (k) { "ok" -> Good; "soon" -> Bad; else -> Muted }
            Text(t, Modifier.clip(RoundedCornerShape(50)).border(1.dp, col.copy(alpha = if (k == "unk" || k == "past") 0.3f else 0.5f), RoundedCornerShape(50))
                .background(if (k == "ok" || k == "soon") col.copy(alpha = 0.08f) else Color.Transparent).padding(horizontal = 9.dp, vertical = 3.dp),
                color = col, fontSize = 12.sp, fontWeight = if (k == "unk") FontWeight.Normal else FontWeight.SemiBold,
                textDecoration = if (k == "past") TextDecoration.LineThrough else null)
        }
    }
}

@Composable
private fun ConfCard(c: Conference, status: String, note: String, onStatus: (String) -> Unit, onNote: () -> Unit, open: (String) -> Unit) {
    var expanded by remember(c.id) { mutableStateOf(false) }
    val main = c.areas.firstOrNull { it in Job.MAIN_AREAS }
    val accent = if (c.mine) areaColor(main ?: c.areas.firstOrNull() ?: "other") else null
    val s = c.startsIn
    Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(16.dp))
        .background(accent?.copy(alpha = 0.07f) ?: MaterialTheme.colorScheme.surface)
            .drawBehind { if (accent != null) drawRect(accent, size = androidx.compose.ui.geometry.Size(4.dp.toPx(), size.height)) }) {
        Column(Modifier.weight(1f).clickable { expanded = !expanded }.padding(start = 18.dp, end = 14.dp, top = 14.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(dateRange(c), fontSize = 12.5.sp, fontWeight = FontWeight.SemiBold)
                if (s != null) Text(if (s <= 0) "on now" else if (s == 1L) "tomorrow" else if (s < 60) "in $s days" else "in ${Math.round(s / 30.4)} months", fontSize = 12.sp, color = Muted)
                if (status.isNotEmpty()) Pill(CONF_STATUS[status] ?: status, MaterialTheme.colorScheme.onPrimary, MaterialTheme.colorScheme.primary, bold = true)
            }
            Text(c.title + if (c.acronym.isNotEmpty() && !c.title.contains(c.acronym)) " (${c.acronym})" else "", fontWeight = FontWeight.SemiBold, fontSize = 16.sp, fontFamily = Serif)
            Text(c.where.ifEmpty { "Location not given" }, color = Muted, fontSize = 13.sp)
            DeadlineTags(c)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                c.areas.forEach { a -> Row(verticalAlignment = Alignment.CenterVertically) { Dot(areaColor(a), 7); Spacer(Modifier.width(4.dp)); Text(AREA_NAME[a] ?: a, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) } }
                if (c.why.isNotEmpty()) Text("for you", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            }
            if (c.summary.isNotEmpty()) Text(c.summary, fontSize = 13.sp, maxLines = if (expanded) 30 else 3, overflow = TextOverflow.Ellipsis)
            if (expanded && c.series.isNotEmpty()) Text("Series: ${c.series.joinToString(", ")}", fontSize = 12.sp, color = Muted)
            if (expanded && c.contact.isNotEmpty()) Text("Contact: ${c.contact}", fontSize = 12.sp, color = Muted)
            if (note.isNotEmpty()) Text("Note: $note", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.primary)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (c.url.isNotEmpty()) Act("Website ↗", true) { open(c.url) }
                Act("INSPIRE ↗", true) { open(c.inspire) }
                Act(if (note.isEmpty()) "Add note" else "Edit note", false) { onNote() }
            }
            StatusRow(status, onStatus)
        }
    }
}

@Composable
private fun StatusRow(status: String, onStatus: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        CONF_STATUS.forEach { (k, label) -> Act(label, false, selected = status == k) { onStatus(k) } }
    }
}

@Composable
private fun Act(text: String, primary: Boolean, selected: Boolean = false, onClick: () -> Unit) {
    val bg = when { selected -> MaterialTheme.colorScheme.primary; primary -> MaterialTheme.colorScheme.primaryContainer; else -> MaterialTheme.colorScheme.surfaceVariant }
    val fg = when { selected -> MaterialTheme.colorScheme.onPrimary; primary -> MaterialTheme.colorScheme.onPrimaryContainer; else -> MaterialTheme.colorScheme.onSurface }
    Text(text, Modifier.clip(RoundedCornerShape(50)).background(bg).clickable { onClick() }.padding(horizontal = 12.dp, vertical = 7.dp),
        color = fg, fontSize = 13.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
}
