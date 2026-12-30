package io.github.subhajitiitg.radar

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.lifecycleScope
import io.github.subhajitiitg.radar.sync.SyncWorker
import io.github.subhajitiitg.radar.ui.AppState
import io.github.subhajitiitg.radar.ui.RadarApp
import io.github.subhajitiitg.radar.ui.RadarTheme
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private lateinit var app: AppState
    private val askNotify = registerForActivityResult(ActivityResultContracts.RequestPermission()) { }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // light status / navigation bar icons on the always-dark Night theme
        enableEdgeToEdge(androidx.activity.SystemBarStyle.dark(android.graphics.Color.TRANSPARENT), androidx.activity.SystemBarStyle.dark(android.graphics.Color.TRANSPARENT))
        app = AppState(this)
        val start = intent?.getStringExtra("open")
        setContent { RadarTheme { RadarApp(app, start) } }
        SyncWorker.schedule(this)
        if (Build.VERSION.SDK_INT >= 33) askNotify.launch(Manifest.permission.POST_NOTIFICATIONS)
    }

    override fun onResume() {
        super.onResume()
        // back in the foreground: quietly check for new papers (at most every 15 minutes)
        // (or, if the first load failed for lack of a connection, try again)
        if (!app.repo.loaded || System.currentTimeMillis() - app.lastCheck > 15 * 60_000) {
            lifecycleScope.launch { app.refresh(fresh = true, quiet = true) }
        } else if (app.repo.loaded && app.library.syncEnabled) { // at launch the first refresh syncs the library
            lifecycleScope.launch { app.syncLibrary() } // pull library changes made on other devices
        }
    }
}
