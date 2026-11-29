@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)

package io.github.subhajitiitg.radar.ui

import android.net.Uri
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
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.KeyboardArrowLeft
import androidx.compose.material.icons.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.AssistChip
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.ScrollableTabRow
import androidx.compose.material3.Switch
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavHostController
import io.github.subhajitiitg.radar.data.AREAS
import io.github.subhajitiitg.radar.data.AREA_NAME
import io.github.subhajitiitg.radar.data.JOURNALS
import io.github.subhajitiitg.radar.data.Kind
import io.github.subhajitiitg.radar.data.Paper
import io.github.subhajitiitg.radar.data.Status
import kotlinx.coroutines.launch
import java.time.LocalDate

// ---------------------------------------------------------------- shared bits
@Composable
private fun Bar(title: String, nav: NavHostController? = null, back: Boolean = false, actions: @Composable () -> Unit = {}) {
    TopAppBar(
        title = { Text(title, fontWeight = FontWeight.SemiBold) },
        navigationIcon = { if (back && nav != null) IconButton(onClick = { nav.popBackStack() }) { Icon(Icons.Filled.ArrowBack, "Back") } },
        actions = { actions() },
        colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background),
    )
}

@Composable
private fun SettingsAction(nav: NavHostController) = IconButton(onClick = { nav.navigate("settings") }) { Icon(Icons.Filled.Settings, "Settings") }

@Composable
private fun <T> ChipsLine(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    LazyRow(contentPadding = PaddingValues(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        items(options) { (v, label) -> FilterChip(selected = v == selected, onClick = { onSelect(v) }, label = { Text(label) }) }
    }
}

private fun since(daysBack: Long, latest: String): String =
    runCatching { LocalDate.parse(latest).minusDays(daysBack - 1).toString() }.getOrDefault(latest)

@Composable
private fun PaperList(app: AppState, nav: NavHostController, papers: List<Paper>, loading: Boolean, empty: String,
                      header: @Composable () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    PullToRefreshBox(isRefreshing = app.refreshing, onRefresh = { scope.launch { app.refresh(fresh = true) } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item { header() }
            if (loading) item { LinearProgressIndicator(Modifier.fillMaxWidth().padding(16.dp)) }
            else if (papers.isEmpty()) item { Empty(empty) }
            items(papers.distinctBy { it.key }, key = { it.key }) { p ->
                if (p.lite) BriefRow(p) { nav.openPaper(app, it) } else PaperCard(p, app) { nav.openPaper(app, it) }
            }
        }
    }
}

// ---------------------------------------------------------------- TODAY
@Composable
fun TodayScreen(app: AppState, nav: NavHostController) {
    val days = remember(app.tick) { app.repo.days }
    var idx by rememberSaveable { mutableIntStateOf(-1) }
    val i = if (days.isEmpty()) -1 else if (idx < 0 || idx >= days.size) days.size - 1 else idx
    val day = if (i >= 0) days[i] else ""
    var tab by rememberSaveable { mutableStateOf("foryou") }
    var kind by rememberSaveable { mutableStateOf("") }
    var all by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(day, app.tick) {
        if (day.isEmpty()) { loading = !app.repo.loaded; return@LaunchedEffect }
        loading = true
        val m = day.take(7)
        all = app.repo.month(m).filter { it.date == day } + app.repo.published(m).filter { it.date == day }
        loading = false
    }
    val th = app.repo.threshold
    val inTab = when (tab) { "foryou" -> all.filter { it.isMatch(th) }; "all" -> all; else -> all.filter { tab in it.topics } }
    val shown = inTab.filter { kind.isEmpty() || it.kind.name == kind }.sortedWith(compareByDescending<Paper> { it.match }.thenByDescending { it.scoreOf(tab) })
    val kc = Kind.entries.associateWith { k -> inTab.count { it.kind == k } }

    Column {
        Bar("Today", actions = { SettingsAction(nav) })
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(enabled = i > 0, onClick = { idx = i - 1 }) { Icon(Icons.Filled.KeyboardArrowLeft, "Previous day") }
            Column(Modifier.weight(1f), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (day.isEmpty()) "Loading…" else fmtDay(day), fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                Text("${all.count { it.kind == Kind.PREPRINT }} preprints · ${all.count { it.kind == Kind.CROSS }} cross-lists · ${all.count { it.kind == Kind.PUBLISHED }} published", color = Muted, fontSize = 12.sp)
            }
            IconButton(enabled = i in 0 until days.size - 1, onClick = { idx = i + 1 }) { Icon(Icons.Filled.KeyboardArrowRight, "Next day") }
        }
        val tabs = listOf("foryou" to "For you", "all" to "All") + AREAS.map { it to (AREA_NAME[it] ?: it) }
        ScrollableTabRow(selectedTabIndex = tabs.indexOfFirst { it.first == tab }.coerceAtLeast(0), edgePadding = 8.dp, containerColor = MaterialTheme.colorScheme.background) {
            tabs.forEach { (k, label) -> Tab(selected = tab == k, onClick = { tab = k }, text = { Text(label) }) }
        }
        Spacer(Modifier.height(6.dp))
        ChipsLine(listOf("" to "All ${inTab.size}") + Kind.entries.map { it.name to "${it.label}s ${kc[it] ?: 0}" }, kind) { kind = it }
        PaperList(app, nav, shown, loading,
            empty = if (tab == "foryou" && kind.isEmpty()) "Nothing matched your profile on this day. Try All." else "No papers here on this day.")
    }
}

private fun Paper.scoreOf(tab: String) = if (tab in AREAS) (if (tab in topics) 1.0 else 0.0) else 0.0

// ---------------------------------------------------------------- FOR YOU
private val RANGES = listOf(7L to "1 week", 14L to "2 weeks", 30L to "1 month", 90L to "3 months", 180L to "6 months", 365L to "1 year")

@Composable
fun ForYouScreen(app: AppState, nav: NavHostController) {
    val ctx = LocalContext.current
    var mode by rememberSaveable { mutableStateOf("matches") }
    var range by rememberSaveable { mutableStateOf(14L) }
    var papers by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(range, app.tick) {
        val latest = app.repo.latestDay.ifEmpty { return@LaunchedEffect }
        loading = true
        papers = app.repo.range(since(range, latest), latest, withPublished = true).filter { it.isMatch(app.repo.threshold) }.sortedByDescending { it.match }
        loading = false
    }
    Column {
        Bar("For you", actions = { SettingsAction(nav) })
        ChipsLine(listOf("matches" to "Matches", "cited" to "Cited you"), mode) { mode = it }
        if (mode == "matches") {
            Spacer(Modifier.height(4.dp))
            ChipsLine(RANGES, range) { range = it }
            PaperList(app, nav, papers, loading, "No matches in this period.") {
                Text("${papers.size} papers match your research", Modifier.padding(16.dp, 8.dp), color = Muted, fontSize = 13.sp)
            }
        } else {
            val cites = app.repo.citing
            LazyColumn(contentPadding = PaddingValues(bottom = 16.dp)) {
                item { Text("New papers citing your work (INSPIRE)", Modifier.padding(16.dp, 8.dp), color = Muted, fontSize = 13.sp) }
                if (cites.isEmpty()) item { Empty("No new citations yet.") }
                items(cites) { c ->
                    Column(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp)) {
                        Text(io.github.subhajitiitg.radar.data.tex(c.title), fontWeight = FontWeight.Medium, fontSize = 15.sp,
                            modifier = Modifier.padding(bottom = 2.dp))
                        Text("${c.authors.take(3).joinToString(", ") { it.substringBefore(",") }}${if (c.authors.size > 3) " et al." else ""} · ${c.date}${if (c.self) " · self" else ""}",
                            color = Muted, fontSize = 12.sp)
                        Text("cites " + c.refers.joinToString(", "), color = MaterialTheme.colorScheme.primary, fontSize = 12.sp)
                        TextButton(onClick = { openUrl(ctx, c.url) }, contentPadding = PaddingValues(0.dp)) { Text("Open") }
                    }
                    HorizontalDivider(color = MaterialTheme.colorScheme.outline)
                }
            }
        }
    }
}

// ---------------------------------------------------------------- EXPLORE (search + topics + journals)
@Composable
fun ExploreScreen(app: AppState, nav: NavHostController) {
    var q by rememberSaveable { mutableStateOf("") }
    val groups = remember(app.tick) { app.repo.allTags() }
    Column {
        Bar("Explore", actions = { SettingsAction(nav) })
        OutlinedTextField(
            value = q, onValueChange = { q = it }, singleLine = true,
            placeholder = { Text("Search titles, authors, tags…") },
            leadingIcon = { Icon(Icons.Filled.Search, null) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { if (q.isNotBlank()) nav.navigate("search/" + Uri.encode(q.trim())) }),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
            item { SectionTitle("Journals", "recently published") }
            item {
                FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    JOURNALS.forEach { j -> AssistChip(onClick = { nav.navigate("journal/$j") }, label = { Text(j) }) }
                }
            }
            items(groups) { (cat, tags) ->
                SectionTitle(if (cat == "method") "Method · type" else AREA_NAME[cat] ?: cat)
                FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    tags.forEach { t -> FilterChip(selected = false, onClick = { nav.openTopic(t) }, label = { Text(t) }) }
                }
            }
        }
    }
}

private val LONG_RANGES = listOf(365L to "1 year", 5 * 365L to "5 years", 30 * 365L to "All time")

@Composable
fun TopicScreen(app: AppState, nav: NavHostController, tag: String) {
    var range by rememberSaveable { mutableStateOf(365L) }
    var sort by rememberSaveable { mutableStateOf("new") }
    var papers by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(range, app.tick) {
        val latest = app.repo.latestDay.ifEmpty { return@LaunchedEffect }
        loading = true
        val from = maxOf(since(range, latest), "2000-01-01")
        val ys = (from.take(4).toInt()..latest.take(4).toInt()).map { it.toString() }
        papers = ys.flatMap { app.repo.year(it) }.filter { it.date >= from && tag in it.tags }
        loading = false
    }
    val list = if (sort == "cites") papers.sortedByDescending { it.cites } else papers.sortedByDescending { it.date }
    Column {
        Bar(tag, nav, back = true)
        ChipsLine(LONG_RANGES, range) { range = it }
        Spacer(Modifier.height(4.dp))
        ChipsLine(listOf("new" to "Newest", "cites" to "Most cited"), sort) { sort = it }
        PaperList(app, nav, list.take(500), loading, "No papers with this tag in this period.") {
            Text("${papers.size} papers${if (papers.size > 500) " · showing 500" else ""}", Modifier.padding(16.dp, 8.dp), color = Muted, fontSize = 13.sp)
        }
    }
}

@Composable
fun JournalScreen(app: AppState, nav: NavHostController, j: String) {
    var range by rememberSaveable { mutableStateOf(30L) }
    var papers by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(range, app.tick) {
        val latest = maxOf(app.repo.latestDay, LocalDate.now().toString())
        loading = true
        val from = since(range, latest)
        papers = app.repo.pubMonths.filter { it >= from.take(7) }.flatMap { app.repo.published(it) }
            .filter { it.pub == j && it.date >= from }.sortedByDescending { it.date }
        loading = false
    }
    Column {
        Bar(j, nav, back = true)
        ChipsLine(listOf(7L to "1 week", 30L to "1 month", 90L to "3 months"), range) { range = it }
        PaperList(app, nav, papers, loading, "Nothing in your areas from $j in this period.") {
            Text("${papers.size} papers in your areas", Modifier.padding(16.dp, 8.dp), color = Muted, fontSize = 13.sp)
        }
    }
}

@Composable
fun SearchScreen(app: AppState, nav: NavHostController, q: String) {
    var scope by rememberSaveable { mutableStateOf(365L) }
    var papers by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(scope, q, app.tick) {
        val latest = app.repo.latestDay.ifEmpty { return@LaunchedEffect }
        loading = true
        val from = maxOf(since(scope, latest), "2000-01-01")
        val words = q.lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }
        val ys = (from.take(4).toInt()..latest.take(4).toInt()).map { it.toString() }
        papers = ys.flatMap { app.repo.year(it) }.filter { p ->
            p.date >= from && words.all { w -> (p.title + " " + p.authors.joinToString(" ") + " " + p.key + " " + p.tags.joinToString(" ")).lowercase().contains(w) }
        }.sortedByDescending { it.date }
        loading = false
    }
    Column {
        Bar("“$q”", nav, back = true)
        ChipsLine(LONG_RANGES, scope) { scope = it }
        PaperList(app, nav, papers.take(500), loading, "No papers found.") {
            Text("${papers.size} results", Modifier.padding(16.dp, 8.dp), color = Muted, fontSize = 13.sp)
        }
    }
}

// ---------------------------------------------------------------- LIBRARY
@Composable
fun LibraryScreen(app: AppState, nav: NavHostController) {
    var st by rememberSaveable { mutableStateOf("") }
    val items = app.library.items.values.sortedByDescending { it.updated }
    val shown = items.filter { st.isEmpty() || it.status.name == st }.map { it.paper }
    Column {
        Bar("Library", actions = { SettingsAction(nav) })
        ChipsLine(listOf("" to "All ${items.size}") + Status.entries.map { s -> s.name to "${s.label} ${items.count { it.status == s }}" }, st) { st = it }
        LazyColumn(contentPadding = PaddingValues(bottom = 16.dp)) {
            if (shown.isEmpty()) item { Empty(if (items.isEmpty()) "Tap ♥ on a paper to save it here." else "Nothing here.") }
            items(shown.distinctBy { it.key }, key = { it.key }) { p -> PaperCard(p, app) { nav.openPaper(app, it) } }
        }
    }
}

// ---------------------------------------------------------------- SETTINGS
@Composable
fun SettingsScreen(app: AppState, nav: NavHostController) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var notify by remember { mutableStateOf(app.settings.notify) }
    Column {
        Bar("Settings", nav, back = true)
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Data", fontWeight = FontWeight.SemiBold)
            Text("Updated ${app.repo.updated}. New papers are published 4 times a day; the app checks in the background about every 6 hours and when you open it.", color = Muted, fontSize = 14.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AssistChip(onClick = { scope.launch { app.refresh(fresh = true) } }, label = { Text("Sync now") }, leadingIcon = { Icon(Icons.Filled.Refresh, null) })
                AssistChip(onClick = { openUrl(ctx, "https://github.com/SubhajitIITG/arxiv_radar/actions/workflows/update.yml") }, label = { Text("Run update (owner)") })
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Notifications", fontWeight = FontWeight.SemiBold)
                    Text("Tell me when new papers match my research", color = Muted, fontSize = 14.sp)
                }
                Switch(checked = notify, onCheckedChange = { notify = it; app.settings.notify = it })
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            Text("More on the website", fontWeight = FontWeight.SemiBold)
            Text("Trends, monthly AI insights and the Ask Radar chat are on the website.", color = Muted, fontSize = 14.sp)
            AssistChip(onClick = { openUrl(ctx, "https://subhajitiitg.github.io/arxiv_radar/") }, label = { Text("Open Flavor Radar website") })
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            Text("Flavor Radar · data from arXiv, INSPIRE-HEP and the journals. Maintained by Subhajit Kala.", color = Muted, fontSize = 13.sp)
        }
    }
}

@Suppress("unused")
@Composable
private fun Centered(content: @Composable () -> Unit) = Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { content() }
