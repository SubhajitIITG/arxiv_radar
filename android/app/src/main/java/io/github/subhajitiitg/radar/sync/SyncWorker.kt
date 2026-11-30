package io.github.subhajitiitg.radar.sync

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import io.github.subhajitiitg.radar.MainActivity
import io.github.subhajitiitg.radar.R
import io.github.subhajitiitg.radar.data.Repo
import io.github.subhajitiitg.radar.data.Settings
import java.util.concurrent.TimeUnit

/** Background check (about every 6 h, only on a network): downloads new data and notifies about matching papers. */
class SyncWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        val repo = Repo(applicationContext)
        val settings = Settings(applicationContext)
        val before = settings.lastSeenUpdate
        repo.refresh(fresh = true)
        if (repo.updated.isEmpty() || repo.updated == before) return Result.success()
        settings.lastSeenUpdate = repo.updated
        if (!settings.notify || before.isEmpty()) return Result.success()
        val day = repo.days.lastOrNull() ?: return Result.success()   // newest arXiv listing day
        val ms = listOf(io.github.subhajitiitg.radar.data.prevMonth(day.take(7)), day.take(7))
        val today = ms.flatMap { repo.month(it) }.filter { it.listingDay == day }
        val mine = today.filter { it.isMatch(repo.threshold) }.sortedByDescending { it.match }
        if (mine.isEmpty()) return Result.success()
        notify(applicationContext, "${mine.size} new paper${if (mine.size > 1) "s" else ""} for you",
            mine.take(3).joinToString("\n") { "• " + io.github.subhajitiitg.radar.data.tex(it.title) })
        return Result.success()
    }

    companion object {
        private const val CHANNEL = "new_papers"

        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("radar-sync", ExistingPeriodicWorkPolicy.KEEP, req)
        }

        fun notify(ctx: Context, title: String, text: String) {
            if (Build.VERSION.SDK_INT >= 33 &&
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, "New papers", NotificationManager.IMPORTANCE_DEFAULT))
            val open = PendingIntent.getActivity(ctx, 0, Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val n = NotificationCompat.Builder(ctx, CHANNEL)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(title)
                .setContentText(text.lineSequence().firstOrNull() ?: "")
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(open)
                .setAutoCancel(true)
                .build()
            NotificationManagerCompat.from(ctx).notify(1, n)
        }
    }
}
