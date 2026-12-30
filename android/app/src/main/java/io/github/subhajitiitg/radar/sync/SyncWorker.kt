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
        jobAlerts(repo)
        confAlerts(repo)
        if (repo.updated.isEmpty() || repo.updated == before) return Result.success()
        settings.lastSeenUpdate = repo.updated
        if (!settings.notify || before.isEmpty()) return Result.success()
        val day = repo.days.lastOrNull() ?: return Result.success()   // newest arXiv listing day
        val ms = listOf(io.github.subhajitiitg.radar.data.prevMonth(day.take(7)), day.take(7))
        val today = ms.flatMap { repo.month(it) }.filter { it.listingDay == day }
        // the data is rebuilt several times a day: announce each matching paper only once
        val seen = settings.notified.toSet()
        val mine = today.filter { it.isMatch(repo.threshold) && it.key !in seen }.sortedByDescending { it.match }
        // blocked by Android: keep them un-announced, so they are announced once notifications are allowed
        if (mine.isEmpty() || !canNotify(applicationContext)) return Result.success()
        settings.notified = settings.notified + mine.map { it.key }
        notify(applicationContext, "${mine.size} new paper${if (mine.size > 1) "s" else ""} for you",
            mine.take(3).joinToString("\n") { "• " + io.github.subhajitiitg.radar.data.tex(it.title) })
        return Result.success()
    }

    /** Owner only: new jobs in your field, and deadline reminders. */
    private suspend fun jobAlerts(repo: Repo) {
        if (!repo.owner.isAdmin) return
        val jobs = io.github.subhajitiitg.radar.data.Jobs(applicationContext, repo.owner)
        if (!jobs.alerts || !jobs.load()) return
        val fresh = jobs.newInField()
        if (fresh.isNotEmpty()) notify(applicationContext,
            "${fresh.size} new job${if (fresh.size > 1) "s" else ""} in your field",
            fresh.take(4).joinToString("\n") { j -> "• ${j.title} — ${j.institution}${j.deadline.takeIf { it.isNotEmpty() }?.let { ", deadline $it" } ?: ""}" },
            channel = JOB_CHANNEL, id = 2, open = "jobs")
        val due = jobs.dueReminders()
        if (due.isNotEmpty()) notify(applicationContext,
            if (due.size == 1) "Deadline ${if (due[0].second == 0L) "today" else "in ${due[0].second} day${if (due[0].second > 1) "s" else ""}"}: ${due[0].first.title}"
            else "${due.size} job deadlines coming up",
            due.take(5).joinToString("\n") { (j, d) -> "• ${if (d == 0L) "today" else "${d}d"} · ${j.title} — ${j.institution}" },
            channel = JOB_CHANNEL, id = 3, open = "jobs")
    }

    /** Owner only: conference deadline reminders, and new conferences matching your research. */
    private suspend fun confAlerts(repo: Repo) {
        if (!repo.owner.isAdmin) return
        val confs = io.github.subhajitiitg.radar.data.Conferences(applicationContext, repo.owner)
        if (!confs.alerts || !confs.load()) return
        fun inD(d: Long) = if (d == 0L) "today" else if (d == 1L) "tomorrow" else "in $d days"
        val due = confs.dueReminders()
        if (due.isNotEmpty()) notify(applicationContext,
            if (due.size == 1) "${due[0].what} ${inD(due[0].days)}: ${due[0].conf.acronym.ifEmpty { due[0].conf.title }}" else "${due.size} conference deadlines coming up",
            due.take(5).joinToString("\n") { "• ${it.what} ${inD(it.days)} · ${it.conf.title}" },
            channel = CONF_CHANNEL, id = 4, open = "conferences")
        val fresh = confs.newForYou()
        if (fresh.isNotEmpty()) notify(applicationContext,
            "${fresh.size} new conference${if (fresh.size > 1) "s" else ""} for your research",
            fresh.take(4).joinToString("\n") { c -> "• ${c.title}${c.where.takeIf { it.isNotEmpty() }?.let { ", $it" } ?: ""}${c.nextDeadline.takeIf { it.isNotEmpty() }?.let { " · deadline $it" } ?: ""}" },
            channel = CONF_CHANNEL, id = 5, open = "conferences")
    }

    companion object {
        private const val CHANNEL = "new_papers"
        private const val JOB_CHANNEL = "jobs"
        private const val CONF_CHANNEL = "conferences"

        fun schedule(ctx: Context) {
            val req = PeriodicWorkRequestBuilder<SyncWorker>(6, TimeUnit.HOURS)
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork("radar-sync", ExistingPeriodicWorkPolicy.KEEP, req)
        }

        /** True when Android lets this app show notifications (permission granted and not switched off in settings). */
        fun canNotify(ctx: Context) = (Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
            NotificationManagerCompat.from(ctx).areNotificationsEnabled()

        fun notify(ctx: Context, title: String, text: String, channel: String = CHANNEL, id: Int = 1, open: String? = null) {
            if (!canNotify(ctx)) return
            val nm = ctx.getSystemService(NotificationManager::class.java)
            nm.createNotificationChannel(NotificationChannel(channel, when (channel) { JOB_CHANNEL -> "Jobs"; CONF_CHANNEL -> "Conference deadlines"; else -> "New papers" }, NotificationManager.IMPORTANCE_DEFAULT))
            val intent = Intent(ctx, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_NEW_TASK)
            if (open != null) intent.putExtra("open", open)
            val pi = PendingIntent.getActivity(ctx, id, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val n = NotificationCompat.Builder(ctx, channel)
                .setSmallIcon(R.drawable.ic_notify)
                .setContentTitle(title)
                .setContentText(text.lineSequence().firstOrNull() ?: "")
                .setStyle(NotificationCompat.BigTextStyle().bigText(text))
                .setContentIntent(pi)
                .setAutoCancel(true)
                .build()
            NotificationManagerCompat.from(ctx).notify(id, n)
        }
    }
}
