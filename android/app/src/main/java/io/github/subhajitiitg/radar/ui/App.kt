package io.github.subhajitiitg.radar.ui

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Home
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import kotlinx.coroutines.launch
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import io.github.subhajitiitg.radar.data.Library
import io.github.subhajitiitg.radar.data.Paper
import io.github.subhajitiitg.radar.data.Repo
import io.github.subhajitiitg.radar.data.Settings

/** App-wide state shared by all screens. */
class AppState(ctx: Context) {
    val repo = Repo(ctx.applicationContext)
    val library = Library(ctx.applicationContext)
    val settings = Settings(ctx.applicationContext)
    val ai = io.github.subhajitiitg.radar.data.Ai(ctx.applicationContext)
    var tick by mutableIntStateOf(0)            // bumps whenever new data arrived
    var refreshing by mutableStateOf(false)
    var open: Paper? by mutableStateOf(null)     // paper shown on the detail screen (most recent)
    val opened = java.util.concurrent.ConcurrentHashMap<String, Paper>() // every paper opened, by key, so Back shows the right one
    var message: String? by mutableStateOf(null)
    var lastCheck = 0L
    var attempted by mutableStateOf(false)      // a first load was tried (it may have failed offline)
    var syncStatus by mutableStateOf("")
    var isAdmin by mutableStateOf(repo.owner.isAdmin)   // owner logged in: private sections visible
    val jobs = io.github.subhajitiitg.radar.data.Jobs(ctx.applicationContext, repo.owner)
    var jobsTick by mutableIntStateOf(0)
    val confs = io.github.subhajitiitg.radar.data.Conferences(ctx.applicationContext, repo.owner)
    var confsTick by mutableIntStateOf(0)

    suspend fun ownerLogIn(key: String): String? {
        val err = repo.owner.logIn(key) ?: run { isAdmin = true; repo.clearPrivate(); refresh(fresh = true, quiet = true, force = true); return null }
        return err
    }
    /** The owner key was refused by GitHub (keys expire). If the Library sync key works, use it instead. */
    suspend fun healOwnerKey(): Boolean {
        if (!repo.owner.rejected) return false
        val alt = library.syncToken.trim()
        if (alt.isEmpty() || alt == repo.owner.token) return false
        return repo.owner.logIn(alt) == null // stores the key when GitHub accepts it as the owner's
    }
    fun ownerLogOut() { repo.owner.logOut(); isAdmin = false; repo.clearPrivate(); scope.launch { refresh(fresh = false, quiet = true, force = true) } }
    private val scope = kotlinx.coroutines.MainScope()
    private var syncJob: kotlinx.coroutines.Job? = null

    init {
        // library changes are pushed to the private sync repository a few seconds later
        library.onChange = {
            if (library.syncEnabled) {
                syncJob?.cancel()
                syncJob = scope.launch { kotlinx.coroutines.delay(4000); syncStatus = library.sync() }
            }
        }
    }

    private var lastLibSync = 0L
    /** Pulls and pushes the Library; opening Library or returning to the app within a minute of a sync does not sync again. */
    suspend fun syncLibrary(force: Boolean = false): String {
        if (!force && System.currentTimeMillis() - lastLibSync < 60_000) return syncStatus
        lastLibSync = System.currentTimeMillis()
        val m = library.sync(); syncStatus = m; return m
    }

    private var inFlight = false
    private var again = false      // a forced or user-asked refresh arrived while one was running
    private var againQuiet = true

    /** Checks for new data. Screens reload ([tick]) when the data changed, on the first load, when the user asked
     *  (pull to refresh, Sync now) or when [force]d (log in / out). It runs in the app's own scope, so leaving a
     *  screen mid-refresh never stops it halfway; a request that arrives while one is running is not dropped. */
    suspend fun refresh(fresh: Boolean, quiet: Boolean = false, force: Boolean = false) {
        if (inFlight) {
            if (force || !quiet) { again = true; againQuiet = againQuiet && quiet; if (!quiet) refreshing = true }
            return
        }
        scope.launch { runRefresh(fresh, quiet, force) }.join()
    }

    private suspend fun runRefresh(fresh0: Boolean, quiet0: Boolean, force0: Boolean) {
        var fresh = fresh0; var quiet = quiet0; var force = force0
        inFlight = true
        try {
            while (true) {
                refreshing = !quiet
                val first = !repo.loaded
                val c = try { repo.refresh(fresh) } catch (e: kotlinx.coroutines.CancellationException) { throw e } catch (_: Exception) { false }
                val changed = if (isAdmin && healOwnerKey()) { repo.clearPrivate(); runCatching { repo.refresh(true) }; true } else c
                if (repo.loaded) { lastCheck = System.currentTimeMillis(); settings.lastSeenUpdate = repo.updated }
                attempted = true
                if (changed || first || force || !quiet) tick++
                if (changed) message = "New papers loaded"
                else if (!quiet && fresh) message = if (repo.loaded) "Up to date · data updated ${repo.updated}" else "No connection · try again later"
                if (!again) break
                again = false; fresh = true; force = true; quiet = againQuiet; againQuiet = true
            }
        } finally { inFlight = false; refreshing = false }
        if (library.syncEnabled) syncLibrary()
    }
}

private data class Tab(val route: String, val label: String, val icon: Int)

private val TABS = listOf(
    // one line-icon family, the same as on the website
    Tab("today", "Today", io.github.subhajitiitg.radar.R.drawable.ic_tab_today),
    Tab("foryou", "For you", io.github.subhajitiitg.radar.R.drawable.ic_tab_foryou),
    Tab("explore", "Explore", io.github.subhajitiitg.radar.R.drawable.ic_tab_explore),
    Tab("library", "Library", io.github.subhajitiitg.radar.R.drawable.ic_tab_library),
    Tab("notebook", "Notebook", io.github.subhajitiitg.radar.R.drawable.ic_tab_notebook),
)

private val PRIVATE_TABS = setOf("foryou", "library", "notebook")

@Composable
private fun OwnerOnly(nav: NavHostController) {
    androidx.compose.foundation.layout.Column(Modifier.padding(32.dp), verticalArrangement = androidx.compose.foundation.layout.Arrangement.spacedBy(12.dp)) {
        Text("Owner only", style = MaterialTheme.typography.headlineSmall)
        Text("This section is private. Log in with your GitHub key in Settings → Owner login.")
        androidx.compose.material3.Button(onClick = { nav.navigate("settings") }) { Text("Open Settings") }
    }
}

fun NavHostController.openPaper(app: AppState, p: Paper) { app.open = p; app.opened[p.key] = p; navigate("paper/" + Uri.encode(p.key)) }
fun NavHostController.openTopic(tag: String) = navigate("topic/" + Uri.encode(tag))

@Composable
fun RadarApp(app: AppState, startRoute: String? = null) {
    val nav = rememberNavController()
    LaunchedEffect(startRoute) { if (startRoute != null && app.isAdmin) nav.navigate(startRoute) }
    val snack = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { if (!app.repo.loaded) app.refresh(fresh = true, quiet = true) }
    LaunchedEffect(app.message) { app.message?.let { snack.showSnackbar(it); app.message = null } }

    val route = nav.currentBackStackEntryAsState().value?.destination?.route
    Scaffold(
        snackbarHost = { SnackbarHost(snack) },
        bottomBar = {
            val tabs = TABS.filter { app.isAdmin || it.route !in PRIVATE_TABS }
            if (route in tabs.map { it.route }) NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 0.dp) {
                tabs.forEach { t ->
                    NavigationBarItem(
                        selected = route == t.route,
                        onClick = {
                            nav.navigate(t.route) {
                                popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                launchSingleTop = true; restoreState = true
                            }
                        },
                        icon = { Icon(androidx.compose.ui.res.painterResource(t.icon), t.label) },
                        colors = androidx.compose.material3.NavigationBarItemDefaults.colors(
                            selectedIconColor = MaterialTheme.colorScheme.primary, selectedTextColor = MaterialTheme.colorScheme.onSurface,
                            indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                            unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant, unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant),
                        label = { Text(t.label, fontSize = 12.sp) },
                    )
                }
            }
        },
        containerColor = MaterialTheme.colorScheme.background,
        contentWindowInsets = WindowInsets(0, 0, 0, 0), // screens handle the status bar themselves (no double gap)
    ) { pad ->
        NavHost(nav, startDestination = "today", modifier = Modifier.padding(bottom = pad.calculateBottomPadding())) {
            composable("today") { TodayScreen(app, nav) }
            composable("foryou") { if (app.isAdmin) ForYouScreen(app, nav) else OwnerOnly(nav) }
            composable("explore") { ExploreScreen(app, nav) }
            composable("library") { if (app.isAdmin) LibraryScreen(app, nav) else OwnerOnly(nav) }
            composable("people") { PeopleScreen(app, nav) }
            composable("notebook") { if (app.isAdmin) NotebookScreen(app) else OwnerOnly(nav) }
            composable("jobs") { if (app.isAdmin) JobsScreen(app, nav) else OwnerOnly(nav) }
            composable("conferences") { if (app.isAdmin) ConferencesScreen(app, nav) else OwnerOnly(nav) }
            composable("paper/{key}") { e -> val key = e.arguments?.getString("key") ?: ""
                (app.opened[key] ?: app.open)?.let { PaperScreen(app, nav, it) } ?: ReopenPaper(app, nav, key) }
            composable("topic/{tag}") { TopicScreen(app, nav, it.arguments?.getString("tag") ?: "") }
            composable("journal/{j}") { JournalScreen(app, nav, it.arguments?.getString("j") ?: "PRD") }
            composable("search/{q}") { SearchScreen(app, nav, it.arguments?.getString("q") ?: "") }
            composable("settings") { SettingsScreen(app, nav) }
        }
    }
}

/** After Android closed the app in the background, a restored paper page knows only the paper's id: look it up again
 *  (new-style arXiv ids name their year) and go back if it cannot be found, instead of showing a blank page. */
@androidx.compose.runtime.Composable
private fun ReopenPaper(app: AppState, nav: androidx.navigation.NavHostController, key: String) {
    androidx.compose.runtime.LaunchedEffect(key) {
        val y = Regex("""^(\d{2})(0[1-9]|1[0-2])\.\d{4,5}""").find(key)?.let { "20" + it.groupValues[1] }
        val p = y?.let { yr -> runCatching { app.repo.year(yr).firstOrNull { it.key == key }?.let { app.repo.full(it) } }.getOrNull() }
        if (p != null) { app.opened[key] = p; app.open = p } else nav.popBackStack()
    }
    androidx.compose.material3.LinearProgressIndicator(androidx.compose.ui.Modifier.fillMaxWidth())
}
