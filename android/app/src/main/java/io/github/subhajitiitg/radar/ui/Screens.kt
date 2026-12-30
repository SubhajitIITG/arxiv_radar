@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)

package io.github.subhajitiitg.radar.ui

import io.github.subhajitiitg.radar.data.SearchNorm
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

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
import androidx.compose.foundation.verticalScroll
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
import androidx.compose.foundation.clickable
import androidx.compose.runtime.DisposableEffect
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
import io.github.subhajitiitg.radar.data.section
import io.github.subhajitiitg.radar.data.approxListing
import io.github.subhajitiitg.radar.data.prevMonth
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
private fun <T> ChipsLine(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) = PillRow(options, selected, onSelect = onSelect)

private fun since(daysBack: Long, latest: String): String =
    runCatching { LocalDate.parse(latest).minusDays(daysBack - 1).toString() }.getOrDefault(latest)

@Composable
private fun PaperList(app: AppState, nav: NavHostController, papers: List<Paper>, loading: Boolean, empty: String,
                      sections: Boolean = false, header: @Composable () -> Unit = {}) {
    val scope = rememberCoroutineScope()
    PullToRefreshBox(isRefreshing = app.refreshing, onRefresh = { scope.launch { app.refresh(fresh = true) } }, modifier = Modifier.fillMaxSize()) {
        LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(bottom = 16.dp)) {
            item { header() }
            if (loading) item { LinearProgressIndicator(Modifier.fillMaxWidth().padding(16.dp)) }
            else if (papers.isEmpty()) item { Empty(empty) }
            val list = papers.distinctBy { it.key }
            items(list.size, key = { list[it].key }) { i ->
                val p = list[i]
                if (sections) {
                    val sc = p.section()
                    if (i == 0 || list[i - 1].section() != sc)
                        SectionTitle(if (sc == 9) "Published in journals" else io.github.subhajitiitg.radar.data.SECTION_NAME[sc])
                }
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
    var tab by rememberSaveable { mutableStateOf(if (app.isAdmin) "foryou" else "all") }
    if (!app.isAdmin && tab == "foryou") tab = "all"
    var kind by rememberSaveable { mutableStateOf("") }
    var all by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var others by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var othersFor by remember { mutableStateOf("") } // the day (and data version) the Full arXiv extras belong to
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(day, app.tick) {
        if (day.isEmpty()) { loading = !app.attempted; return@LaunchedEffect } // offline first launch: no endless spinner
        loading = true
        val ms = listOf(prevMonth(day.take(7)), day.take(7))
        val prevDay = days.getOrNull(i - 1) ?: ""
        all = ms.flatMap { app.repo.month(it) }.filter { it.listingDay == day } +
            ms.distinct().flatMap { app.repo.published(it) }.filter { it.date > prevDay && it.date <= day }
        loading = false
    }
    // the rest of hep-ph/ex/lat ("Full arXiv") is loaded only when that tab is opened
    LaunchedEffect(day, tab, app.tick) {
        val key = "$day#${app.tick}"
        if (tab == "full" && day.isNotEmpty() && othersFor != key) {
            others = listOf(prevMonth(day.take(7)), day.take(7)).flatMap { m -> app.repo.other(m).filter { it.listingDay == day } + app.repo.replaced(m).filter { approxListing(it.date) == day } }
            othersFor = key
        }
    }
    val th = app.repo.threshold
    val extra = if (othersFor.startsWith("$day#")) others else emptyList()
    val inTab = remember(all, extra, tab, th) { when (tab) { "foryou" -> all.filter { it.isMatch(th) }; "all" -> all; "full" -> all + extra; else -> all.filter { tab in it.topics } } }
    val shown = remember(inTab, kind, tab) { inTab.filter { kind.isEmpty() || it.kind.name == kind }.let { l ->
        if (tab == "full") l.sortedWith(io.github.subhajitiitg.radar.data.ARXIV_ORDER)
        else l.sortedWith(compareBy<Paper> { if (tab == "all") io.github.subhajitiitg.radar.data.areaPriority(it.area) else 0 }.thenByDescending { it.match }.thenByDescending { it.scoreOf(tab) })
    } }
    val kc = remember(inTab) { Kind.entries.associateWith { k -> inTab.count { it.kind == k } } }

    val np = all.count { it.kind == Kind.PREPRINT }; val nc = all.count { it.kind == Kind.CROSS }; val nj = all.count { it.kind == Kind.PUBLISHED }
    Column {
        ScreenHeader(
            kicker = if (i == days.size - 1) "Today · arXiv" else "arXiv",
            title = if (day.isEmpty()) (if (app.attempted && !app.repo.loaded) "Offline" else "Loading…") else fmtDay(day).substringBeforeLast(" "),
            subtitle = "${plural(np, "preprint")} · ${plural(nc, "cross-list")} · $nj published",
        ) {
            IconButton(enabled = i > 0, onClick = { idx = i - 1 }) { Icon(Icons.Filled.KeyboardArrowLeft, "Previous day") }
            IconButton(enabled = i in 0 until days.size - 1, onClick = { idx = i + 1 }) { Icon(Icons.Filled.KeyboardArrowRight, "Next day") }
            SettingsAction(nav)
        }
        BriefCard(app, nav, day, all)
        val tabs = (if (app.isAdmin) listOf("foryou" to "For you") else emptyList()) + listOf("all" to "All") + AREAS.map { it to (AREA_NAME[it] ?: it) } + listOf("full" to "Full arXiv")
        PillRow(tabs, tab, dots = AREAS.associateWith { areaColor(it) }) { tab = it }
        Spacer(Modifier.height(10.dp))
        Segmented(listOf(Triple("", "All", inTab.size), Triple("PREPRINT", "Preprint", kc[Kind.PREPRINT] ?: 0),
            Triple("CROSS", "Cross-list", kc[Kind.CROSS] ?: 0)) + (if (tab == "full") listOf(Triple("REPLACED", "Replaced", kc[Kind.REPLACED] ?: 0)) else emptyList()) +
            Triple("PUBLISHED", "Published", kc[Kind.PUBLISHED] ?: 0), kind) { kind = it }
        Spacer(Modifier.height(6.dp))
        if (tab == "full") Text("arXiv order: new submissions (hep-ph, hep-ex, hep-lat), then cross-lists, then replacements, by arXiv number.",
            Modifier.padding(horizontal = 16.dp, vertical = 4.dp), color = Muted, fontSize = 12.5.sp)
        PaperList(app, nav, shown, loading, sections = tab == "full",
            empty = if (tab == "foryou" && kind.isEmpty()) "Nothing matched your profile on this day. Try All." else "No papers here on this day.")
    }
}

@Composable
private fun BriefCard(app: AppState, nav: NavHostController, day: String, papers: List<Paper>) {
    val scope = rememberCoroutineScope()
    var brief by remember(day) { mutableStateOf(app.ai.cachedBrief(day)) }
    var busy by remember(day) { mutableStateOf(false) }
    var err by remember(day) { mutableStateOf<String?>(null) }
    var open by remember(day) { mutableStateOf(brief != null) }
    if (day.isEmpty() || papers.isEmpty()) return
    if (!open) {
        Row(Modifier.padding(start = 16.dp, bottom = 8.dp)) {
            AssistChip(onClick = {
                if (!app.ai.ready) { app.message = "Add your free Gemini key in Settings to use Brief me"; return@AssistChip }
                open = true
                if (brief == null && !busy) {
                    busy = true; err = null
                    scope.launch {
                        runCatching { app.ai.brief(day, papers.sortedByDescending { it.match }, app.repo.profileThemes) }
                            .onSuccess { brief = it }.onFailure { err = it.message }
                        busy = false
                    }
                }
            }, label = { Text("✦  Brief me on this day") })
        }
        return
    }
    androidx.compose.material3.Card(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 10.dp),
        shape = androidx.compose.foundation.shape.RoundedCornerShape(18.dp),
        colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("BRIEFING · GEMINI", fontSize = 11.sp, letterSpacing = 1.2.sp, fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.weight(1f))
                TextButton(onClick = { open = false }) { Text("Hide") }
            }
            when {
                busy -> LinearProgressIndicator(Modifier.fillMaxWidth())
                err != null -> Text(err!!, color = MaterialTheme.colorScheme.error, fontSize = 14.sp)
                brief != null -> {
                    Text(brief!!.overview, fontFamily = Serif, fontSize = 16.sp, lineHeight = 23.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                    brief!!.picks.forEach { pk ->
                        val p = papers.firstOrNull { it.key == pk.key }
                        if (p != null) Column(Modifier.fillMaxWidth().clickable { nav.openPaper(app, p) }.padding(vertical = 4.dp)) {
                            Text(io.github.subhajitiitg.radar.data.tex(p.title), fontWeight = FontWeight.SemiBold, fontSize = 14.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                            Text(pk.why, fontSize = 13.sp, color = MaterialTheme.colorScheme.onPrimaryContainer.copy(alpha = 0.8f))
                        }
                    }
                }
            }
        }
    }
}

private fun plural(n: Int, w: String) = "$n $w" + if (n == 1) "" else "s"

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
        val latest = app.repo.latestDay.ifEmpty { if (app.attempted) loading = false; return@LaunchedEffect } // offline first launch: no endless spinner
        loading = true
        papers = app.repo.range(since(range, latest), latest, withPublished = true).filter { it.isMatch(app.repo.threshold) }.sortedByDescending { it.match }
        loading = false
    }
    Column {
        ScreenHeader("Your radar", "For you", if (mode == "matches") "${papers.size} papers match your research" else "${app.repo.citing.count { !it.self }} new citations by others") { SettingsAction(nav) }
        Segmented(listOf(Triple("matches", "Matches", papers.size), Triple("cited", "Cited you", app.repo.citing.size)), mode) { mode = it }
        if (mode == "matches") {
            Spacer(Modifier.height(8.dp))
            ChipsLine(RANGES, range) { range = it }
            Spacer(Modifier.height(6.dp))
            PaperList(app, nav, papers, loading, "No matches in this period.")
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
        ScreenHeader("Discover", "Explore", "Search 2000–today · topics · journals") { SettingsAction(nav) }
        OutlinedTextField(
            value = q, onValueChange = { q = it }, singleLine = true,
            placeholder = { Text("Search titles, authors, tags…") },
            leadingIcon = { Icon(Icons.Filled.Search, null) },
            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { if (q.isNotBlank()) nav.navigate("search/" + Uri.encode(q.trim())) }),
            shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp),
        )
        LazyColumn(contentPadding = PaddingValues(bottom = 24.dp)) {
            item {
                androidx.compose.material3.Card(onClick = { nav.navigate("people") }, modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 10.dp),
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
                    colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                    Column(Modifier.padding(16.dp)) {
                        Text("People", fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                        Text("Researchers in flavour, EFT and colliders · who works on what", color = Muted, fontSize = 13.sp)
                    }
                }
            }
            if (app.isAdmin) item {
                androidx.compose.material3.Card(onClick = { nav.navigate("jobs") }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
                    colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                    Column(Modifier.padding(16.dp)) {
                        Text("Jobs", fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                        Text("Postdoc positions from INSPIRE and AcademicJobsOnline · your applications", color = Muted, fontSize = 13.sp)
                    }
                }
            }
            if (app.isAdmin) item {
                androidx.compose.material3.Card(onClick = { nav.navigate("conferences") }, modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                    shape = androidx.compose.foundation.shape.RoundedCornerShape(16.dp),
                    colors = androidx.compose.material3.CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                    Column(Modifier.padding(16.dp)) {
                        Text("Conferences", fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                        Text("Upcoming HEP conferences from INSPIRE · open deadlines first · your plans", color = Muted, fontSize = 13.sp)
                    }
                }
            }
            item { SectionTitle("Journals", "recently published") }
            item {
                FlowRow(Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    JOURNALS.forEach { j -> AssistChip(onClick = { nav.navigate("journal/$j") }, label = { Text(j) }) }
                }
            }
            items(groups) { (cat, tags) ->
                SectionTitle(if (cat == "method") "Method · type" else if (cat == "exp") "Experimental papers · flavour & precision" else if (cat == "expc") "Experimental papers · colliders" else if (cat == "future") "Future colliders & facilities" else AREA_NAME[cat] ?: cat)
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
        val latest = app.repo.latestDay.ifEmpty { if (app.attempted) loading = false; return@LaunchedEffect } // offline first launch: no endless spinner
        loading = true
        val from = maxOf(since(range, latest), "2000-01-01")
        val ys = (from.take(4).toInt()..latest.take(4).toInt()).map { it.toString() }
        val loaded = ys.map { app.repo.year(it) }
        papers = withContext(Dispatchers.Default) { loaded.flatten().filter { it.date >= from && app.repo.hasTopic(it, tag) } }
        loading = false
    }
    val list = remember(papers, sort) { if (sort == "cites") papers.sortedByDescending { it.cites } else papers.sortedByDescending { it.date } }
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
    var area by rememberSaveable { mutableStateOf("") }
    val shown = if (area.isEmpty()) papers else papers.filter { area in it.topics }
    Column {
        Bar(j, nav, back = true)
        ChipsLine(listOf(7L to "1 week", 30L to "1 month", 90L to "3 months"), range) { range = it }
        Spacer(Modifier.height(6.dp))
        PillRow(listOf("" to "All ${papers.size}") + AREAS.map { a -> a to "${AREA_NAME[a]} ${papers.count { a in it.topics }}" }, area,
            dots = AREAS.associateWith { areaColor(it) }) { area = it }
        PaperList(app, nav, shown, loading, "Nothing in this area from $j in this period.") {
            Text("${shown.size} papers${if (area.isNotEmpty()) " in ${AREA_NAME[area]}" else " in your areas"}", Modifier.padding(16.dp, 8.dp), color = Muted, fontSize = 13.sp)
        }
    }
}

@Composable
fun SearchScreen(app: AppState, nav: NavHostController, q: String) {
    var scope by rememberSaveable { mutableStateOf(30 * 365L) }
    var papers by remember { mutableStateOf<List<Paper>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    LaunchedEffect(scope, q, app.tick) {
        val latest = app.repo.latestDay.ifEmpty { if (app.attempted) loading = false; return@LaunchedEffect } // offline first launch: no endless spinner
        loading = true
        val from = maxOf(since(scope, latest), "2000-01-01")
        val raw = q.lowercase().split(Regex("\\s+")).filter { it.isNotBlank() }
        val words = SearchNorm.words(q) // same rules as the web: R(D*), R(D^{(*)}) and $R_{D^*}$ match alike
        val rawNorm = raw.map { SearchNorm.norm(it) }
        val ys = (from.take(4).toInt()..latest.take(4).toInt()).map { it.toString() }
        val rows = ys.map { app.repo.yearForSearch(it) }
        papers = withContext(Dispatchers.Default) {
            fun nameHit(w: String, names: List<String>) = names.any { n -> n.lowercase().split(NAME_SPLIT).contains(w) }
            rows.flatten().filter { (p, t) ->
                p.date >= from && (SearchNorm.hit(t, words) || raw.indices.all { i -> t.contains(rawNorm[i]) || nameHit(raw[i], p.authors) })
            }.map { it.first }.sortedByDescending { it.date }
        }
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
    var area by rememberSaveable { mutableStateOf("") }
    var tag by rememberSaveable { mutableStateOf("") }
    fun areasOf(p: Paper) = p.topics.map { if (it == "dm" || it == "baryo") "cosmo" else it }.distinct()
    val inSt = items.filter { st.isEmpty() || it.status.name == st }.map { it.paper }
    val inArea = inSt.filter { area.isEmpty() || area in areasOf(it) }
    val tagCounts = inArea.flatMap { it.tags }.groupingBy { it }.eachCount().toList().sortedByDescending { it.second }.take(20)
    val shown = inArea.filter { tag.isEmpty() || tag in it.tags }
    Column {
        LaunchedEffect(Unit) { if (app.library.syncEnabled) app.syncLibrary() }
        ScreenHeader("Your papers", "Library",
            "${items.size} saved · ${items.count { it.note.isNotBlank() }} with notes" + if (app.library.syncEnabled && app.syncStatus.isNotEmpty()) " · ${app.syncStatus}" else "") { SettingsAction(nav) }
        ChipsLine(listOf("" to "All ${items.size}") + Status.entries.map { s -> s.name to "${s.label} ${items.count { it.status == s }}" }, st) { st = it }
        if (items.isNotEmpty()) {
            Spacer(Modifier.height(6.dp))
            PillRow(listOf("" to "All areas ${inSt.size}") + AREAS.map { a -> a to "${AREA_NAME[a]} ${inSt.count { a in areasOf(it) }}" }, area,
                dots = AREAS.associateWith { areaColor(it) }) { area = it; tag = "" }
            if (tagCounts.isNotEmpty()) {
                Spacer(Modifier.height(6.dp))
                PillRow(listOf("" to "Any tag") + tagCounts.map { (t, n) -> t to "$t $n" }, tag) { tag = it }
            }
        }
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
        Column(Modifier.verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            Text("Data", fontWeight = FontWeight.SemiBold)
            Text("Updated ${app.repo.updated}. New papers are published every 2 hours; the app checks in the background about every 6 hours and when you open it.", color = Muted, fontSize = 14.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AssistChip(onClick = { scope.launch { app.refresh(fresh = true) } }, label = { Text("Sync now") }, leadingIcon = { Icon(Icons.Filled.Refresh, null) })
                AssistChip(onClick = { openUrl(ctx, "https://github.com/SubhajitIITG/arxiv_radar/actions/workflows/update.yml") }, label = { Text("Run update (owner)") })
            }
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            OwnerSettings(app)
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            if (app.isAdmin) LibrarySettings(app)
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            AiSettings(app)
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            if (app.isAdmin) {
                var granted by remember { mutableStateOf(io.github.subhajitiitg.radar.sync.SyncWorker.canNotify(ctx)) }
                // check again when coming back from the phone's settings
                @Suppress("DEPRECATION") val owner = androidx.compose.ui.platform.LocalLifecycleOwner.current
                DisposableEffect(owner) {
                    val obs = androidx.lifecycle.LifecycleEventObserver { _, e -> if (e == androidx.lifecycle.Lifecycle.Event.ON_RESUME) granted = io.github.subhajitiitg.radar.sync.SyncWorker.canNotify(ctx) }
                    owner.lifecycle.addObserver(obs); onDispose { owner.lifecycle.removeObserver(obs) }
                }
                val openSettings = {
                    runCatching { ctx.startActivity(android.content.Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, ctx.packageName).addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK)) }
                    Unit
                }
                val ask = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.RequestPermission()) { ok ->
                    granted = io.github.subhajitiitg.radar.sync.SyncWorker.canNotify(ctx)
                    if (!ok && !granted) openSettings() // Android stops showing the request after two refusals
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text("Notifications", fontWeight = FontWeight.SemiBold)
                        Text(if (notify && !granted) "Android is blocking notifications for this app. Tap here to allow them."
                             else "Tell me when new papers match my research (each paper once)", color = Muted, fontSize = 14.sp,
                             modifier = if (notify && !granted) Modifier.clickable { if (android.os.Build.VERSION.SDK_INT >= 33) ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) else openSettings() } else Modifier)
                    }
                    Switch(checked = notify, onCheckedChange = {
                        notify = it; app.settings.notify = it
                        if (it && !granted) { if (android.os.Build.VERSION.SDK_INT >= 33) ask.launch(android.Manifest.permission.POST_NOTIFICATIONS) else openSettings() }
                    })
                }
                HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            }
            Text("More on the website", fontWeight = FontWeight.SemiBold)
            Text("Trends, monthly AI insights and the Ask Radar chat are on the website.", color = Muted, fontSize = 14.sp)
            AssistChip(onClick = { openUrl(ctx, "https://subhajitiitg.github.io/arxiv_radar/") }, label = { Text("Open Flavor Radar website") })
            HorizontalDivider(color = MaterialTheme.colorScheme.outline)
            Text("Flavor Radar · data from arXiv, INSPIRE-HEP and the journals. Maintained by Subhajit Kala.", color = Muted, fontSize = 13.sp)
        }
    }
}

@Composable
private fun LibrarySettings(app: AppState) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var repo by remember { mutableStateOf(app.library.syncRepo) }
    var token by remember { mutableStateOf(app.library.syncToken) }
    var status by remember { mutableStateOf(if (app.library.syncEnabled) "Syncing with ${app.library.syncRepo}" + (if (app.library.lastSync.isNotEmpty()) " · last ${app.library.lastSync}" else "") else "Not set up.") }
    val restore = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) runCatching {
            val text = ctx.contentResolver.openInputStream(uri)!!.bufferedReader().use { it.readText() }
            val n = app.library.merge(org.json.JSONObject(text))
            app.message = "Restored $n paper${if (n == 1) "" else "s"}"
            app.library.onChange?.invoke()
        }.onFailure { app.message = "That file isn't a Flavor Radar backup" }
    }
    Text("Library sync", fontWeight = FontWeight.SemiBold)
    Text("Same saved papers, notes and reading status on the website and this app, through your private GitHub repository (e.g. SubhajitIITG/arxiv_radar_library) and a fine-grained token with Contents: Read and write.",
        color = Muted, fontSize = 14.sp)
    OutlinedTextField(repo, { repo = it }, singleLine = true, placeholder = { Text("owner/repository") },
        shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
    OutlinedTextField(token, { token = it }, singleLine = true, placeholder = { Text("github_pat_…") },
        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
        shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth())
    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AssistChip(onClick = {
            app.library.syncRepo = repo; app.library.syncToken = token; status = "Syncing…"
            scope.launch { status = app.syncLibrary(force = true) }
        }, label = { Text("Save & sync") })
        if (app.library.syncEnabled) AssistChip(onClick = { status = "Syncing…"; scope.launch { status = app.syncLibrary(force = true) } }, label = { Text("Sync now") })
        AssistChip(onClick = { shareText(ctx, "flavor-radar-library.json", app.library.exportJson()) }, label = { Text("Backup") })
        AssistChip(onClick = { restore.launch(arrayOf("application/json", "text/plain", "*/*")) }, label = { Text("Restore") })
    }
    Text(status, color = Muted, fontSize = 13.sp)
}

@Composable
private fun AiSettings(app: AppState) {
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf(app.ai.key) }
    var status by remember { mutableStateOf(if (app.ai.ready) "Key saved on this phone." else "No key yet.") }
    Text("AI assistant · Gemini (free)", fontWeight = FontWeight.SemiBold)
    Text("Paste your free key from aistudio.google.com/apikey (starts with AIza). It powers Summarise on papers and Brief me on Today, and is stored only in this app.",
        color = Muted, fontSize = 14.sp)
    OutlinedTextField(
        value = key, onValueChange = { key = it }, singleLine = true, placeholder = { Text("AIza…") },
        visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(),
        shape = androidx.compose.foundation.shape.RoundedCornerShape(14.dp), modifier = Modifier.fillMaxWidth(),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        AssistChip(onClick = { app.ai.key = key; status = if (key.isBlank()) "Key removed." else "Key saved on this phone." }, label = { Text("Save") })
        AssistChip(onClick = {
            app.ai.key = key; status = "Testing…"
            scope.launch { status = runCatching { app.ai.test() }.getOrElse { it.message ?: "Error" } }
        }, label = { Text("Test") })
    }
    var pro by remember { mutableStateOf(app.ai.usePro) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text("Use Gemini Pro", fontWeight = FontWeight.Medium)
            Text("Stronger, but lower free limits. Off = Flash (fast).", color = Muted, fontSize = 13.sp)
        }
        Switch(checked = pro, onCheckedChange = { pro = it; app.ai.usePro = it; status = if (it) "Gemini Pro selected" else "Gemini Flash selected" })
    }
    Text(status, color = Muted, fontSize = 13.sp)
}

@Suppress("unused")
@Composable
private fun Centered(content: @Composable () -> Unit) = Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { content() }


@Composable
private fun OwnerSettings(app: AppState) {
    val scope = rememberCoroutineScope()
    var key by remember { mutableStateOf(app.library.syncToken) }
    var msg by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text("Owner login", fontWeight = FontWeight.SemiBold)
        if (app.isAdmin) {
            Text("Logged in as ${app.repo.owner.login}. For you, Cited you, Library and People are open on this phone.", color = Muted, fontSize = 14.sp)
            var alerts by remember { mutableStateOf(app.jobs.alerts) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Job alerts", fontWeight = FontWeight.Medium)
                    Text("New jobs in your field, and reminders before deadlines (Saved jobs: 5, 3 and 1 day before; other jobs in your field: 2 days)", color = Muted, fontSize = 13.sp)
                }
                Switch(checked = alerts, onCheckedChange = { alerts = it; app.jobs.alerts = it })
            }
            var cAlerts by remember { mutableStateOf(app.confs.alerts) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("Conference alerts", fontWeight = FontWeight.Medium)
                    Text("Reminders before deadlines (conferences marked Interested: abstract and registration, 7, 3 and 1 day before; marked Abstract sent or Talk accepted: registration) and new conferences matching your research. Conferences \"for you\" you have not marked: 3 days before", color = Muted, fontSize = 13.sp)
                }
                Switch(checked = cAlerts, onCheckedChange = { cAlerts = it; app.confs.alerts = it })
            }
            androidx.compose.material3.OutlinedButton(onClick = { app.ownerLogOut() }) { Text("Log out") }
        } else {
            Text("For you, Cited you, Library and People are private. Enter your GitHub key (the same fine-grained token as Library sync).", color = Muted, fontSize = 14.sp)
            OutlinedTextField(value = key, onValueChange = { key = it }, singleLine = true, label = { Text("GitHub key") },
                visualTransformation = androidx.compose.ui.text.input.PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
            androidx.compose.material3.Button(enabled = !busy && key.isNotBlank(), onClick = {
                busy = true; msg = "Checking with GitHub…"
                scope.launch { msg = app.ownerLogIn(key) ?: "Welcome back"; busy = false }
            }) { Text("Log in") }
            if (msg.isNotEmpty()) Text(msg, color = Muted, fontSize = 13.sp)
        }
    }
}


private val NAME_SPLIT = Regex("[\\s,.;'-]+")
