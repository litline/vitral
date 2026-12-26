package dev.xuty.vitral.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context

/**
 * Tells Android that there is a transfer that the user has started, for as long as there is one. It does nothing by
 * itself: with it, the app is not stopped when it is not seen or the screen is off, and so the page goes on
 */
class TransferJob : JobService() {
    override fun onStartJob(params: JobParameters): Boolean {
        val notice = current

        // Android has started the app again for this, but the transfers were of the page that is not there anymore
        if (notice == null) {
            return false
        }

        running = this to params
        setNotification(params, NOTICE, draw(this, notice), JOB_END_NOTIFICATION_POLICY_REMOVE)

        return true
    }

    /** There is no network, for example. When there is one, again */
    override fun onStopJob(params: JobParameters): Boolean {
        running = null

        return wanted
    }

    companion object {
        private const val JOB = 1
        private const val NOTICE = 1
        private const val ENDED = 2
        private const val CHANNEL = "transfers"

        private var current: Notice? = null
        private var running: Pair<TransferJob, JobParameters>? = null

        val wanted get() = current != null

        /** The first time it has to be while the app is seen: Android does not take it later */
        fun keep(context: Context, notice: Notice) {
            val first = !wanted

            current = notice

            if (first) {
                manager(context).cancel(ENDED)
                context.getSystemService(JobScheduler::class.java).schedule(
                    JobInfo.Builder(JOB, ComponentName(context, TransferJob::class.java))
                        .setUserInitiated(true)
                        .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .build(),
                )
            } else if (running != null) {
                manager(context).notify(NOTICE, draw(context, notice))
            }
        }

        fun end(context: Context) {
            current = null
            running?.let { (job, params) -> job.jobFinished(params, false) }
            running = null
            context.getSystemService(JobScheduler::class.java).cancel(JOB)
        }

        /** They ended while the user was doing something else */
        fun tell(context: Context, notice: Notice) = manager(context).notify(ENDED, draw(context, notice))

        private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java).apply {
            // Without sound: it is there all the time
            createNotificationChannel(
                NotificationChannel(
                    CHANNEL,
                    context.getString(R.string.vitral_channel),
                    NotificationManager.IMPORTANCE_LOW,
                ),
            )
        }

        private fun draw(context: Context, notice: Notice): Notification {
            val open = context.packageManager.getLaunchIntentForPackage(context.packageName)
            val percent = notice.percent

            manager(context)

            return Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.vitral_notice)
                .setContentTitle(notice.title)
                .setContentText(notice.text)
                .setContentIntent(PendingIntent.getActivity(context, 0, open, PendingIntent.FLAG_IMMUTABLE))
                .setOnlyAlertOnce(true)
                .setOngoing(percent != null)
                .setAutoCancel(percent == null)
                .apply { percent?.let { setProgress(100, it, false) } }
                .build()
        }
    }
}
