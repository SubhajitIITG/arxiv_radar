@file:OptIn(ExperimentalLayoutApi::class, ExperimentalMaterial3Api::class)

package io.github.subhajitiitg.radar.ui

import androidx.compose.foundation.background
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
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import io.github.subhajitiitg.radar.data.AREAS
import io.github.subhajitiitg.radar.data.AREA_NAME
import io.github.subhajitiitg.radar.data.JOB_STATUS
import io.github.subhajitiitg.radar.data.Job
import kotlinx.coroutines.launch

/** Owner only: postdoc jobs (INSPIRE + AcademicJobsOnline), highlighted by research area, with your applications. */
@Composable
fun JobsScreen(app: AppState, nav: NavHostController) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(app.jobs.list.isEmpty()) }
    var view by rememberSaveable { mutableStateOf("mine") }
    var area by rememberSaveable { mutableStateOf("") }
    var noteFor by remember { mutableStateOf<Pair<Job?, String>?>(null) }
    var keyRefused by remember { mutableStateOf(false) }
    LaunchedEffect(Unit) {
        var ok = app.jobs.load()
        if (!ok && app.healOwnerKey()) ok = app.jobs.load()
        if (ok) app.jobsTick++
        keyRefused = !ok && app.repo.owner.rejected
        loading = false
    }
    val tick = app.jobsTick
    val jobs = app.jobs
    val open = remember(tick) { jobs.list.filter { (it.daysLeft ?: 0) >= 0 } }
    // Saved (wishlist): earliest deadline first. Applied (+ Interview/Offer/Rejected): newest application first.
    val appliedSet = setOf("applied", "interview", "offer", "rejected")
    val (savedList, appliedList) = remember(tick) {
        val today = java.time.LocalDate.now().toString()
        fun dl(id: String) = jobs.list.firstOrNull { it.id == id }?.deadline?.takeIf { it.isNotEmpty() }
            ?: jobs.track.optJSONObject(id)?.optJSONObject("snap")?.optString("deadline").orEmpty()
        fun whenOf(id: String) = jobs.track.optJSONObject(id)?.let { it.optString("applied_on").ifEmpty { it.optString("updated") } }.orEmpty()
        val all = jobs.track.keys().asSequence().filter { jobs.status(it).isNotEmpty() || jobs.note(it).isNotEmpty() }.toList()
        val (ap, sv) = all.partition { jobs.status(it) in appliedSet }
        sv.sortedWith(compareBy<String>({ dl(it).let { d -> if (d.isEmpty()) 2 else if (d >= today) 0 else 1 } }, { dl(it).let { d -> if (d >= today) d else "" } }).thenByDescending { dl(it) }) to
            ap.sortedByDescending { whenOf(it) }
    }
    val tracked = if (view == "applied") appliedList else savedList
    val base = when (view) { "mine" -> open.filter { it.mine }; else -> open }
    val list = base.filter { area.isEmpty() || area in it.areas }.sortedBy { it.deadline.ifEmpty { "9999" } }
    val soon = open.filter { it.mine && (it.daysLeft ?: 99) <= 7 && jobs.status(it.id) !in setOf("applied", "rejected") }

    fun edit(job: Job?, id: String, status: String? = null, note: String? = null) = scope.launch {
        val err = jobs.edit(job, id, status, note); app.jobsTick++
        app.message = err ?: if (status != null) "Saved" else "Note saved"
    }

    Column(Modifier.fillMaxSize()) {
        ScreenHeader("INSPIRE · AcademicJobsOnline", "Jobs", if (jobs.updated.isNotEmpty()) "updated ${jobs.updated}" else "")
        Segmented(listOf(Triple("mine", "My field", open.count { it.mine }), Triple("all", "All", open.size), Triple("saved", "Saved", savedList.size), Triple("applied", "Applied", appliedList.size)), view) { view = it }
        if (!loading && jobs.updated.isNotEmpty() && (jobs.ageHours > 12 || jobs.failed.isNotEmpty())) {
            val h = jobs.ageHours
            val msg = buildString {
                if (h > 12) append("This job list has not been refreshed for ${if (h > 48) "${h / 24} days" else "$h hours"} (normally every 2 hours). The automatic update is probably missing its key: on GitHub open arxiv_radar → Settings → Secrets and variables → Actions and check LIBRARY_TOKEN.")
                if (jobs.failed.isNotEmpty()) { if (isNotEmpty()) append("\n\n"); append("Not reachable at the last update (previous ads shown): " + jobs.failed.joinToString("; ")) }
            }
            Text("⚠ $msg", color = androidx.compose.ui.graphics.Color(0xFFFF8A4C), fontSize = 13.sp, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
        }
        Spacer(Modifier.height(8.dp))
        if (loading) LinearProgressIndicator(Modifier.fillMaxWidth().padding(16.dp))
        if (view == "saved" || view == "applied") {
            LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
                if (tracked.isEmpty() && !loading) item { Empty(if (keyRefused) "GitHub no longer accepts the owner key saved in this app (keys expire). Your applications are safe. Open Settings, tap Log out under Owner login, then log in with a new key." else if (view == "applied") "Mark jobs as Applied and they are listed here, newest first." else "Save jobs you are interested in: your wishlist, by deadline.") }
                items(tracked, key = { it }) { id ->
                    val j = jobs.list.firstOrNull { it.id == id }
                    if (j != null) JobCard(j, jobs.status(id), jobs.note(id), { edit(j, id, status = it) }, { noteFor = j to id }, { openUrl(ctx, it) })
                    else {
                        val s = jobs.track.optJSONObject(id)?.optJSONObject("snap")
                        TrackedOnly(s?.optString("title") ?: id, s?.optString("institution").orEmpty(), jobs.status(id), jobs.note(id),
                            { s?.optString("url")?.takeIf { it.isNotEmpty() }?.let { u -> openUrl(ctx, u) } }, { edit(null, id, status = it) }, { noteFor = null to id })
                    }
                }
            }
        } else {
            PillRow(listOf("" to "All areas") + AREAS.map { it to (AREA_NAME[it] ?: it) }, area, dots = AREAS.associateWith { areaColor(it) }) { area = it }
            LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
                if (soon.isNotEmpty() && area.isEmpty()) item {
                    SectionTitle("Closing within 7 days", "${soon.size} in your field")
                }
                if (soon.isNotEmpty() && area.isEmpty()) items(soon.sortedBy { it.deadline }, key = { "soon-" + it.id }) { j ->
                    Row(Modifier.fillMaxWidth().clickable { openUrl(ctx, j.url) }.padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(deadlineText(j), color = Color(0xFFFF6B6B), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.width(78.dp))
                        Text(j.title, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    }
                }
                item { SectionTitle(if (view == "mine") "In your field" else "All open jobs", "${list.size} · by deadline") }
                if (list.isEmpty() && !loading) item { Empty(if (keyRefused) "GitHub no longer accepts the owner key saved in this app (keys expire). Your jobs and applications are safe. Open Settings, tap Log out under Owner login, then log in with a new key." else "No jobs here.") }
                items(list, key = { it.id }) { j -> JobCard(j, jobs.status(j.id), jobs.note(j.id), { edit(j, j.id, status = it) }, { noteFor = j to j.id }, { openUrl(ctx, it) }) }
            }
        }
    }
    noteFor?.let { (job, id) ->
        var text by remember(id) { mutableStateOf(jobs.note(id)) }
        AlertDialog(onDismissRequest = { noteFor = null },
            title = { Text("Notes") },
            text = { OutlinedTextField(text, { text = it }, minLines = 4, modifier = Modifier.fillMaxWidth(), placeholder = { Text("Documents sent, referees, dates…") }) },
            confirmButton = { TextButton(onClick = { edit(job, id, note = text); noteFor = null }) { Text("Save") } },
            dismissButton = { TextButton(onClick = { noteFor = null }) { Text("Cancel") } })
    }
}

private fun deadlineText(j: Job): String = when (val d = j.daysLeft) {
    null -> "no deadline"
    0L -> "today"
    1L -> "1 day"
    else -> if (d < 0) "passed" else "$d days"
}

@Composable
private fun JobCard(j: Job, status: String, note: String, onStatus: (String) -> Unit, onNote: () -> Unit, open: (String) -> Unit) {
    var expanded by remember(j.id) { mutableStateOf(false) }
    val main = j.areas.firstOrNull { it in Job.MAIN_AREAS }
    val accent = main?.let { areaColor(it) }
    val d = j.daysLeft
    Row(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(16.dp))
            .background(accent?.copy(alpha = 0.07f) ?: MaterialTheme.colorScheme.surface)
            .drawBehind { if (accent != null) drawRect(accent, size = androidx.compose.ui.geometry.Size(4.dp.toPx(), size.height)) },
    ) {
        Column(Modifier.weight(1f).clickable { expanded = !expanded }.padding(start = 18.dp, end = 14.dp, top = 14.dp, bottom = 14.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Pill(j.source + if (j.ajo.isNotEmpty()) " + AJO" else "", Muted, MaterialTheme.colorScheme.surfaceVariant)
                Text(if (j.deadline.isEmpty()) "no deadline given" else "${deadlineText(j)} left · ${fmtDay(j.deadline)}".replace("today left", "deadline today").replace("passed left", "deadline passed"),
                    fontSize = 12.sp, color = if (d != null && d in 0..7) Color(0xFFFF6B6B) else Muted, fontWeight = if (d != null && d in 0..7) FontWeight.SemiBold else FontWeight.Normal)
                if (status.isNotEmpty()) Pill(JOB_STATUS[status] ?: status, MaterialTheme.colorScheme.onPrimary, MaterialTheme.colorScheme.primary, bold = true)
            }
            Text(j.title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, fontFamily = Serif)
            Text(listOf(j.institution, j.region).filter { it.isNotEmpty() }.joinToString(" · "), color = Muted, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                j.areas.forEach { a -> Row(verticalAlignment = Alignment.CenterVertically) { Dot(areaColor(a), 7); Spacer(Modifier.width(4.dp)); Text(AREA_NAME[a] ?: a, fontSize = 12.sp, fontWeight = FontWeight.SemiBold) } }
                j.tags.take(4).forEach { Text(it, fontSize = 11.5.sp, color = Muted, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace) }
                if (j.why.isNotEmpty()) Text("for you", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold)
            }
            if (j.lettersLabel.isNotEmpty()) {
                val sep = j.lettersVia in setOf("email", "interfolio", "portal")
                Text("✉ " + j.lettersLabel + if (sep || j.lettersVia == "request") " — ${j.lettersDetail}" else "", fontSize = 12.5.sp,
                    color = when (j.lettersVia) { "ajo" -> Color(0xFF7FF0A8); "check" -> Muted; "request" -> MaterialTheme.colorScheme.primary; else -> Color(0xFFF4B860) },
                    fontWeight = FontWeight.Medium)
            }
            Text(j.summary, fontSize = 13.sp, maxLines = if (expanded) 30 else 3, overflow = TextOverflow.Ellipsis)
            if (expanded && j.contact.isNotEmpty()) Text("Contact: ${j.contact}", fontSize = 12.sp, color = Muted)
            if (note.isNotEmpty()) Text("Note: $note", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.primary)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Act("Full details ↗", true) { open(j.url) }
                if (j.apply.isNotEmpty() && j.apply != j.url) Act("How to apply ↗", true) { open(j.apply) }
                Act(if (note.isEmpty()) "Add note" else "Edit note", false) { onNote() }
            }
            StatusRow(status, onStatus)
        }
    }
}

@Composable
private fun StatusRow(status: String, onStatus: (String) -> Unit) {
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        JOB_STATUS.forEach { (k, label) ->
            val on = status == k
            Act(label, false, selected = on) { onStatus(k) }
        }
    }
}

@Composable
private fun TrackedOnly(title: String, inst: String, status: String, note: String, onOpen: () -> Unit, onStatus: (String) -> Unit, onNote: () -> Unit) {
    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp).clip(RoundedCornerShape(16.dp)).background(MaterialTheme.colorScheme.surface).padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Text("no longer listed", fontSize = 12.sp, color = Muted)
        Text(title, fontWeight = FontWeight.SemiBold, fontSize = 16.sp, fontFamily = Serif, modifier = Modifier.clickable { onOpen() })
        if (inst.isNotEmpty()) Text(inst, color = Muted, fontSize = 13.sp)
        if (note.isNotEmpty()) Text("Note: $note", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.primary)
        Row { Act(if (note.isEmpty()) "Add note" else "Edit note", false) { onNote() } }
        StatusRow(status, onStatus)
    }
}


/** Tappable chip for job actions (larger than a tag pill). */
@Composable
private fun Act(text: String, primary: Boolean, selected: Boolean = false, onClick: () -> Unit) {
    val bg = when { selected -> MaterialTheme.colorScheme.primary; primary -> MaterialTheme.colorScheme.primaryContainer; else -> MaterialTheme.colorScheme.surfaceVariant }
    val fg = when { selected -> MaterialTheme.colorScheme.onPrimary; primary -> MaterialTheme.colorScheme.onPrimaryContainer; else -> MaterialTheme.colorScheme.onSurface }
    Text(text, Modifier.clip(RoundedCornerShape(50)).background(bg).clickable { onClick() }.padding(horizontal = 12.dp, vertical = 7.dp),
        color = fg, fontSize = 13.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
}
