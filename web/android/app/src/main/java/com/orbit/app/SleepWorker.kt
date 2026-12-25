package com.orbit.app

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.location.SleepSegmentEvent
import java.util.concurrent.TimeUnit

/**
 * A look for last night every half hour, while nights come from Health
 * Connect or from the phone itself (SleepWatch), and once more when a message
 * is due or the phone has just noticed something.
 */
class SleepWorker(ctx: Context, params: WorkerParameters) : CoroutineWorker(ctx, params) {
    override suspend fun doWork(): Result {
        try {
            SleepWatch.look(applicationContext)?.let { soon(applicationContext, it) }
        } catch (e: Exception) {
            // The next look, or the app opening, picks it up.
        }
        return Result.success()
    }

    companion object {
        private const val NAME = "orpit-sleep"
        private const val SOON = "orpit-sleep-soon"

        fun schedule(ctx: Context) {
            WorkManager.getInstance(ctx).enqueueUniquePeriodicWork(
                NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<SleepWorker>(30, TimeUnit.MINUTES).build(),
            )
        }

        fun soon(ctx: Context, wait: Long = 0) {
            WorkManager.getInstance(ctx).enqueueUniqueWork(
                SOON,
                // From inside a look, replacing it would stop the look itself.
                ExistingWorkPolicy.APPEND_OR_REPLACE,
                OneTimeWorkRequestBuilder<SleepWorker>().setInitialDelay(wait, TimeUnit.MILLISECONDS).build(),
            )
        }

        fun cancel(ctx: Context) {
            WorkManager.getInstance(ctx).cancelUniqueWork(NAME)
            WorkManager.getInstance(ctx).cancelUniqueWork(SOON)
        }
    }
}

/** The phone noticed that someone slept. Google Play services sends it, some time after they're up. */
class SleepReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        try {
            if (!SleepSegmentEvent.hasEvents(intent)) return
            val slept = SleepSegmentEvent.extractEvents(intent)
                .filter { it.status != SleepSegmentEvent.STATUS_NOT_DETECTED }
                .map { it.startTimeMillis to it.endTimeMillis }
            if (slept.isEmpty()) return
            SleepWatch.heard(ctx.applicationContext, slept)
            SleepWorker.soon(ctx.applicationContext)
        } catch (e: Exception) {
            // Nothing to keep.
        }
    }
}
