package io.github.subhajitiitg.radar.ui

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.WindowInsets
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
    var open: Paper? by mutableStateOf(null)     // paper shown on the detail screen
    var message: String? by mutableStateOf(null)
    var lastCheck = 0L
    var syncStatus by mutableStateOf("")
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

    suspend fun syncLibrary(): String { val m = library.sync(); syncStatus = m; return m }

    suspend fun refresh(fresh: Boolean, quiet: Boolean = false) {
        if (refreshing) return
        refreshing = !quiet
        val changed = runCatching { repo.refresh(fresh) }.getOrDefault(false)
        lastCheck = System.currentTimeMillis()
        refreshing = false
        settings.lastSeenUpdate = repo.updated
        tick++
        if (library.syncEnabled) syncStatus = library.sync()
        if (changed) message = "New papers loaded"
        else if (!quiet && fresh) message = "Up to date · data updated ${repo.updated}"
    }
}

private data class Tab(val route: String, val label: String, val icon: androidx.compose.ui.graphics.vector.ImageVector)

private val TABS = listOf(
    Tab("today", "Today", Icons.Filled.Home),
    Tab("foryou", "For you", Icons.Filled.Star),
    Tab("explore", "Explore", Icons.Filled.Search),
    Tab("library", "Library", Icons.Filled.Favorite),
    Tab("people", "People", Icons.Filled.Person),
)

fun NavHostController.openPaper(app: AppState, p: Paper) { app.open = p; navigate("paper") }
fun NavHostController.openTopic(tag: String) = navigate("topic/" + Uri.encode(tag))

@Composable
fun RadarApp(app: AppState) {
    val nav = rememberNavController()
    val snack = remember { SnackbarHostState() }
    LaunchedEffect(Unit) { if (!app.repo.loaded) app.refresh(fresh = true, quiet = true) }
    LaunchedEffect(app.message) { app.message?.let { snack.showSnackbar(it); app.message = null } }

    val route = nav.currentBackStackEntryAsState().value?.destination?.route
    Scaffold(
        snackbarHost = { SnackbarHost(snack) },
        bottomBar = {
            if (route in TABS.map { it.route }) NavigationBar(containerColor = MaterialTheme.colorScheme.surface, tonalElevation = 0.dp) {
                TABS.forEach { t ->
                    NavigationBarItem(
                        selected = route == t.route,
                        onClick = {
                            nav.navigate(t.route) {
                                popUpTo(nav.graph.findStartDestination().id) { saveState = true }
                                launchSingleTop = true; restoreState = true
                            }
                        },
                        icon = { Icon(t.icon, t.label) },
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
            composable("foryou") { ForYouScreen(app, nav) }
            composable("explore") { ExploreScreen(app, nav) }
            composable("library") { LibraryScreen(app, nav) }
            composable("people") { PeopleScreen(app, nav) }
            composable("paper") { app.open?.let { PaperScreen(app, nav, it) } }
            composable("topic/{tag}") { TopicScreen(app, nav, it.arguments?.getString("tag") ?: "") }
            composable("journal/{j}") { JournalScreen(app, nav, it.arguments?.getString("j") ?: "PRD") }
            composable("search/{q}") { SearchScreen(app, nav, it.arguments?.getString("q") ?: "") }
            composable("settings") { SettingsScreen(app, nav) }
        }
    }
}
