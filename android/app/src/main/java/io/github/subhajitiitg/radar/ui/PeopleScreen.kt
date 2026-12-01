@file:OptIn(ExperimentalLayoutApi::class)

package io.github.subhajitiitg.radar.ui

import androidx.compose.foundation.Canvas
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
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import io.github.subhajitiitg.radar.data.AREAS
import io.github.subhajitiitg.radar.data.AREA_NAME
import io.github.subhajitiitg.radar.data.People
import io.github.subhajitiitg.radar.data.Person
import kotlin.math.roundToInt

private val ROLES = listOf("" to "All roles", "Faculty" to "Faculty", "Junior faculty" to "Junior faculty", "Postdoc" to "Postdoc", "PhD" to "PhD")
private val MIN_SHARE = listOf(0 to "any", 10 to "≥ 10%", 25 to "≥ 25%", 50 to "≥ 50%", 75 to "≥ 75%")

/**
 * Researchers worldwide (INSPIRE), filtered by country, role and text, and ranked by their share of papers
 * in the areas picked, in the order picked (1st area decides, the 2nd breaks ties, ...).
 */
@Composable
fun PeopleScreen(app: AppState, nav: NavHostController) {
    val ctx = LocalContext.current
    var data by remember { mutableStateOf<People?>(null) }
    var failed by remember { mutableStateOf(false) }
    var q by rememberSaveable { mutableStateOf("") }
    var country by rememberSaveable { mutableStateOf("") }
    var role by rememberSaveable { mutableStateOf("") }
    var order by rememberSaveable { mutableStateOf("") }          // comma-separated areas, in priority order
    var minShare by rememberSaveable { mutableIntStateOf(25) }
    var shown by rememberSaveable { mutableIntStateOf(100) }
    LaunchedEffect(app.tick) { data = app.repo.people(); failed = data == null }

    val areas = order.split(",").filter { it in AREAS }
    val d = data
    val list = remember(d, q, country, role, order, minShare) {
        if (d == null) emptyList() else {
            val t = q.trim().lowercase()
            val f = d.list.filter { p ->
                (country.isEmpty() || p.country.ifEmpty { "Unknown" } == country) && (role.isEmpty() || p.role == role) &&
                    (t.isEmpty() || (p.name + " " + p.institution + " " + p.country).lowercase().contains(t)) &&
                    (areas.isEmpty() || 100 * p.share(areas[0]) >= minShare)
            }
            if (areas.isEmpty()) f.sortedWith(compareByDescending<Person> { it.papers }.thenByDescending { it.cites })
            else f.sortedWith(Comparator { a, b ->
                for (k in areas) {
                    val c = (b.share(k) * 20).roundToInt() - (a.share(k) * 20).roundToInt() // 5% steps
                    if (c != 0) return@Comparator c
                }
                compareValuesBy(b, a, { it.share(areas[0]) }, { it.papers })
            })
        }
    }

    Column(Modifier.fillMaxSize()) {
        ScreenHeader("Researchers · INSPIRE", "People",
            d?.let { "${"%,d".format(it.list.size)} researchers · ${it.countries.size} countries · since ${it.since}" } ?: "")
        when {
            d == null && failed -> Empty("The researcher directory could not be loaded. Check your connection.")
            d == null -> LinearProgressIndicator(Modifier.fillMaxWidth().padding(horizontal = 16.dp))
            else -> LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
                item {
                    OutlinedTextField(
                        value = q, onValueChange = { q = it; shown = 100 }, singleLine = true,
                        placeholder = { Text("Name, institution or country") },
                        leadingIcon = { Icon(Icons.Filled.Search, null) },
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                    )
                }
                item {
                    SectionTitle("Rank by area share", if (areas.isEmpty()) "tap areas in your order" else areas.joinToString(" → ") { AREA_NAME[it] ?: it })
                    FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        AREAS.forEach { a ->
                            val i = areas.indexOf(a)
                            AreaToggle(a, i) {
                                order = (if (i >= 0) areas - a else areas + a).joinToString(",")
                                shown = 100
                            }
                        }
                        if (areas.isNotEmpty()) TextButton(onClick = { order = ""; shown = 100 }) { Text("Clear") }
                    }
                    if (areas.isNotEmpty()) {
                        Spacer(Modifier.height(6.dp))
                        Text("Minimum ${AREA_NAME[areas[0]]} share", Modifier.padding(horizontal = 16.dp), color = Muted, fontSize = 12.sp)
                        Spacer(Modifier.height(4.dp))
                        PillRow(MIN_SHARE, minShare) { minShare = it; shown = 100 }
                    }
                }
                item {
                    SectionTitle("Role")
                    PillRow(ROLES, role) { role = it; shown = 100 }
                    SectionTitle("Country")
                    PillRow(listOf("" to "All") + d.countries.map { (c, n) -> c to "${flagOf(d, c)} $c $n".trim() }, country) { country = it; shown = 100 }
                    Text("${"%,d".format(list.size)} researchers", Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp), color = Muted, fontSize = 12.5.sp)
                    HorizontalDivider()
                }
                items(list.take(shown), key = { it.id }) { p ->
                    PersonRow(p, areas, app.repo) { openUrl(ctx, "https://inspirehep.net/authors/${p.id}") }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                }
                if (list.isEmpty()) item { Empty("No researchers match.") }
                if (list.size > shown) item {
                    Box(Modifier.fillMaxWidth().padding(12.dp), contentAlignment = Alignment.Center) {
                        TextButton(onClick = { shown += 100 }) { Text("Show more · ${"%,d".format(list.size - shown)} left") }
                    }
                }
            }
        }
    }
}

private fun flagOf(d: People, country: String): String = d.list.firstOrNull { it.country == country }?.flag ?: ""

@Composable
private fun AreaToggle(area: String, index: Int, onClick: () -> Unit) {
    val on = index >= 0
    Row(
        Modifier.clip(RoundedCornerShape(50))
            .background(if (on) MaterialTheme.colorScheme.onBackground else MaterialTheme.colorScheme.surface)
            .clickable(onClick = onClick).padding(horizontal = 12.dp, vertical = 7.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (on) {
            Box(Modifier.size(18.dp).clip(CircleShape).background(areaColor(area)), contentAlignment = Alignment.Center) {
                Text("${index + 1}", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        } else Dot(areaColor(area), 7)
        Spacer(Modifier.width(6.dp))
        Text(AREA_NAME[area] ?: area, fontSize = 13.sp, fontWeight = if (on) FontWeight.SemiBold else FontWeight.Normal,
            color = if (on) MaterialTheme.colorScheme.background else MaterialTheme.colorScheme.onSurface)
    }
}

@Composable
private fun PersonRow(p: Person, first: List<String>, repo: io.github.subhajitiitg.radar.data.Repo, onOpen: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(horizontal = 16.dp, vertical = 12.dp), verticalAlignment = Alignment.Top) {
        Donut(p.areas, 44)
        Spacer(Modifier.width(12.dp))
        Column(Modifier.weight(1f)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(p.name, fontWeight = FontWeight.SemiBold, fontSize = 15.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f, fill = false))
                if (p.role.isNotEmpty()) {
                    Spacer(Modifier.width(6.dp))
                    Pill(p.role.uppercase(), MaterialTheme.colorScheme.primary, MaterialTheme.colorScheme.primary.copy(alpha = 0.1f))
                }
            }
            Text(listOf(p.flag, p.institution.ifEmpty { "Institution unknown" } + if (p.country.isNotEmpty()) " · ${p.country}" else "").filter { it.isNotEmpty() }.joinToString(" "),
                color = Muted, fontSize = 12.5.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(3.dp))
            val rank = { k: String -> first.indexOf(k).let { if (it < 0) 99 else it } }
            val shares = p.areas.entries.sortedWith(compareBy<Map.Entry<String, Int>> { rank(it.key) }.thenByDescending { it.value })
                .take(maxOf(3, first.size)).filter { it.value > 0 || it.key in first }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                shares.forEach { (k, _) ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Dot(areaColor(k), 6); Spacer(Modifier.width(4.dp))
                        Text("${AREA_NAME[k] ?: k} ${(100 * p.share(k)).roundToInt()}%", fontSize = 12.sp,
                            fontWeight = if (k in first) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1)
                    }
                }
            }
            if (p.tags.isNotEmpty()) {
                Spacer(Modifier.height(4.dp))
                Text(p.tags.take(5).joinToString("  ·  "), color = Muted, fontSize = 11.5.sp, fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (p.bai.isNotEmpty()) {
                var life by remember(p.bai) { mutableStateOf(repo.lifetimeCached(p.bai)) }
                LaunchedEffect(p.bai) { if (life == null) life = repo.lifetime(p.bai) }
                Text(life?.let { (n, c, h) -> "Lifetime: $n papers · ${"%,d".format(c)} citations · h-index $h" } ?: "Lifetime totals loading…",
                    fontSize = 12.5.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 2.dp))
            }
            Text("In your areas since 2016: ${p.papers} papers · ${"%,d".format(p.cites)} citations · last ${p.last}", color = Muted, fontSize = 11.5.sp, modifier = Modifier.padding(top = 1.dp))
        }
    }
}

/** Ring chart of the share of papers per area. */
@Composable
private fun Donut(areas: Map<String, Int>, size: Int) {
    val total = areas.values.sum().toFloat().coerceAtLeast(1f)
    val track = MaterialTheme.colorScheme.surfaceVariant
    val parts = (AREAS + "other").mapNotNull { k -> areas[k]?.takeIf { it > 0 }?.let { areaColor(k) to it / total } }
    Canvas(Modifier.size(size.dp)) {
        val w = this.size.width * 0.16f
        val s = Size(this.size.width - w, this.size.height - w)
        val o = Offset(w / 2, w / 2)
        drawArc(track, 0f, 360f, false, o, s, style = Stroke(w))
        var start = -90f
        parts.forEach { (c, f) -> drawArc(c, start, 360f * f, false, o, s, style = Stroke(w)); start += 360f * f }
    }
}
