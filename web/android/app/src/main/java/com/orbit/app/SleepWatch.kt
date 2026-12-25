package com.orbit.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.android.gms.location.ActivityRecognition
import com.google.android.gms.location.SleepSegmentRequest
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId
import kotlin.math.abs
import kotlin.math.roundToInt

/**
 * Last night without opening Orpit, from either of two places: Health
 * Connect, where a watch or a sleep app saves it, and the phone itself, which
 * can tell from its light and movement when someone was asleep (Google's
 * Sleep API) for anyone without a watch.
 *
 * SleepWorker looks every half hour, and SleepReceiver is told when the phone
 * has noticed a night. A new one goes on the widgets, into the account, and
 * into a morning message when they want one. The app says what's on through
 * OrbitSleep.configure, and leaves the words, their usual hours and the
 * switches in the widgets' data (web/src/lib/widgetData.ts).
 */
object SleepWatch {
    private const val PREFS = "orpit_sleep"
    private const val CHANNEL = "sleep"
    private const val HOUR = 3_600_000L
    /** How the app names a night the phone noticed (web/src/lib/nights.ts). */
    const val PHONE = "Phone"

    fun prefs(ctx: Context) = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    private fun zone() = ZoneId.systemDefault()

    // ---- What's on ----

    fun configure(ctx: Context, health: Boolean, phone: Boolean, apiBase: String, token: String?, asks: String) {
        val p = prefs(ctx)
        val was = p.getBoolean("phone", false)
        p.edit().apply {
            putBoolean("health", health)
            putBoolean("phone", phone)
            putString("apiBase", apiBase)
            if (token.isNullOrEmpty()) remove("token") else putString("token", token)
            putString("asks", asks)
            // Turned off, or signed out: what was noticed goes with it.
            if (!phone) remove("stretches").remove("waiting")
            if (!phone && !health) remove("night")
        }.apply()
        if (phone) listen(ctx) else if (was) stopListening(ctx)
        if (health || phone) SleepWorker.schedule(ctx) else SleepWorker.cancel(ctx)
    }

    // ---- The phone's own noticing ----

    fun phoneCan(ctx: Context): Boolean = try {
        GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(ctx) == ConnectionResult.SUCCESS
    } catch (e: Exception) {
        false
    }

    /** Before Android 10 there was nothing to ask. */
    fun phoneAllowed(ctx: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACTIVITY_RECOGNITION) == PackageManager.PERMISSION_GRANTED

    private fun noticed(ctx: Context): PendingIntent {
        // Google Play services fills in the nights, so it has to be mutable.
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        return PendingIntent.getBroadcast(ctx, 5200, Intent(ctx, SleepReceiver::class.java), PendingIntent.FLAG_UPDATE_CURRENT or mutable)
    }

    @Volatile private var listening = false

    /** A restart of the phone forgets it, so SleepWorker's first look after one asks again. */
    @SuppressLint("MissingPermission")
    private fun listen(ctx: Context) {
        if (listening || !phoneAllowed(ctx) || !phoneCan(ctx)) return
        try {
            ActivityRecognition.getClient(ctx).requestSleepSegmentUpdates(noticed(ctx), SleepSegmentRequest(SleepSegmentRequest.SEGMENT_EVENTS_ONLY))
                .addOnSuccessListener { listening = true }
        } catch (e: Exception) {
            // Tried again at the next look.
        }
    }

    @SuppressLint("MissingPermission")
    private fun stopListening(ctx: Context) {
        listening = false
        try {
            ActivityRecognition.getClient(ctx).removeSleepSegmentUpdates(noticed(ctx))
        } catch (e: Exception) {
            // Whatever still arrives is ignored: it's off.
        }
    }

    /** Keep the stretches the phone just reported, with the last two days' of them. */
    @Synchronized
    fun heard(ctx: Context, more: List<Pair<Long, Long>>) {
        val p = prefs(ctx)
        if (!p.getBoolean("phone", false)) return
        val since = System.currentTimeMillis() - 48 * HOUR
        val all = (stretches(ctx) + more).filter { it.second > since }.distinct().sortedBy { it.first }.takeLast(60)
        p.edit().putString("stretches", JSONArray(all.map { JSONArray(listOf(it.first, it.second)) }).toString()).apply()
    }

    private fun stretches(ctx: Context): List<Pair<Long, Long>> = try {
        val a = JSONArray(prefs(ctx).getString("stretches", "[]"))
        (0 until a.length()).map { a.getJSONArray(it) }.map { it.getLong(0) to it.getLong(1) }
    } catch (e: Exception) {
        emptyList()
    }

    // ---- Health Connect ----

    /** The app that wrote a night, by name (web/src/lib/health.ts, sourceLabel). */
    private fun sourceLabel(vararg names: String?): String {
        val p = names.filterNotNull().joinToString(" ").lowercase()
        return when {
            "fitbit" in p -> "Fitbit"
            "com.google.android.apps.fitness" in p -> "Google Fit"
            "shealth" in p || "samsung" in p -> "Samsung Health"
            "garmin" in p -> "Garmin"
            "strava" in p -> "Strava"
            "huawei" in p -> "Huawei Health"
            "xiaomi" in p || "mi.health" in p || "mifit" in p -> "Mi Fitness"
            "oura" in p -> "Oura"
            "whoop" in p -> "Whoop"
            else -> "Health Connect"
        }
    }

    private suspend fun fromHealth(ctx: Context, now: Long): List<SleepNights.Night> {
        if (!StepAlerts.backgroundAvailable(ctx) || !StepAlerts.backgroundGranted(ctx)) return emptyList()
        val read = HealthConnectClient.getOrCreate(ctx).readRecords(
            ReadRecordsRequest(SleepSessionRecord::class, TimeRangeFilter.between(Instant.ofEpochMilli(now - 36 * HOUR), Instant.ofEpochMilli(now)))
        )
        return read.records.mapNotNull { r ->
            val stages = r.stages.mapNotNull { s ->
                val kind = when (s.stage) {
                    SleepSessionRecord.STAGE_TYPE_DEEP -> 'd'
                    SleepSessionRecord.STAGE_TYPE_REM -> 'r'
                    SleepSessionRecord.STAGE_TYPE_LIGHT, SleepSessionRecord.STAGE_TYPE_SLEEPING -> 'l'
                    SleepSessionRecord.STAGE_TYPE_AWAKE, SleepSessionRecord.STAGE_TYPE_AWAKE_IN_BED -> 'a'
                    else -> return@mapNotNull null
                }
                SleepNights.Stretch(kind, s.startTime.toEpochMilli(), s.endTime.toEpochMilli())
            }
            val device = r.metadata.device
            SleepNights.fromSession(
                r.metadata.id,
                sourceLabel(device?.manufacturer, device?.model, r.metadata.dataOrigin.packageName),
                r.startTime.toEpochMilli(), r.endTime.toEpochMilli(), stages, zone(),
            )
        }
    }

    // ---- Looking ----

    /** One look at both places. Returns how long to wait before the message, when there's one to send later. */
    suspend fun look(ctx: Context): Long? {
        val p = prefs(ctx)
        val health = p.getBoolean("health", false)
        val phone = p.getBoolean("phone", false)
        if (!health && !phone) return null
        if (phone) listen(ctx)
        val now = System.currentTimeMillis()
        val had = saved(ctx)
        // Measured, and three hours old: it won't change any more today.
        val settled = had != null && had.measured && SleepNights.dayOf(had.wake, zone()) == StepAlerts.today() && now - had.wake > 3 * HOUR
        val measured = if (!health || settled) emptyList() else try {
            fromHealth(ctx, now)
        } catch (e: Exception) {
            emptyList()
        }
        val guessed = if (phone) SleepNights.fromPhone(stretches(ctx), PHONE, zone()) else emptyList()
        val night = SleepNights.lastNight(measured + guessed, now, zone())
        if (night != null && SleepNights.isNews(had, night, zone())) {
            p.edit().putString("night", json(night).toString()).apply()
            if (!night.measured) wait(ctx, night)
            Widgets.refreshSleep(ctx)
            dropAsk(ctx)
            // Everything read, so a nap goes along; the server keeps each once.
            send(ctx, if (night.measured) measured else listOf(night))
        }
        return say(ctx, now)
    }

    /** Last night, when the phone knows it and the app hasn't been open since. */
    @JvmStatic
    fun today(ctx: Context): SleepNights.Night? = saved(ctx)?.takeIf { SleepNights.dayOf(it.wake, zone()) == StepAlerts.today() }

    private fun saved(ctx: Context): SleepNights.Night? = try {
        prefs(ctx).getString("night", null)?.let { night(JSONObject(it)) }
    } catch (e: Exception) {
        null
    }

    private fun json(n: SleepNights.Night): JSONObject = JSONObject()
        .put("extId", n.extId).put("source", n.source).put("hours", n.hours).put("quality", n.quality ?: JSONObject.NULL)
        .put("bedH", SleepNights.hourOf(n.bed, zone())).put("wakeH", SleepNights.hourOf(n.wake, zone()))
        .put("bed", n.bed).put("ts", n.wake).put("nap", n.nap).put("asleep", n.measured)
        .put("stages", n.stages?.let { s ->
            JSONObject().put("deep", s.deep).put("rem", s.rem).put("light", s.light).put("awake", s.awake).put("wakes", s.wakes)
                .put("segs", JSONArray(s.segs.map { JSONArray(listOf(it.at, it.min, it.kind.toString())) }))
        } ?: JSONObject.NULL)

    /** Enough of it to compare and to show; the stages were sent already. */
    private fun night(o: JSONObject) = SleepNights.Night(
        o.getString("extId"), o.optString("source"), o.getDouble("hours"), if (o.isNull("quality")) null else o.optInt("quality"),
        o.getLong("bed"), o.getLong("ts"), o.optBoolean("nap"), o.optBoolean("asleep"), null,
    )

    // ---- Into the account ----

    private fun send(ctx: Context, nights: List<SleepNights.Night>) {
        val p = prefs(ctx)
        val token = p.getString("token", null) ?: return
        StepAlerts.post(p.getString("apiBase", "") ?: "", token, "/api/health/import?lean=1", JSONObject().put("nights", JSONArray(nights.map(::json))).put("workouts", JSONArray()))
        // Didn't get there: the app reads Health Connect itself when it opens, and picks up what's waiting here.
    }

    /** A night only this phone knows of waits for the app, in case it never reached the server (or there's no account). */
    @Synchronized
    private fun wait(ctx: Context, n: SleepNights.Night) {
        val all = waiting(ctx).filter { it.optString("extId") != n.extId }.takeLast(13) + json(n)
        prefs(ctx).edit().putString("waiting", JSONArray(all).toString()).apply()
    }

    fun waiting(ctx: Context): List<JSONObject> = try {
        val a = JSONArray(prefs(ctx).getString("waiting", "[]"))
        (0 until a.length()).map { a.getJSONObject(it) }
    } catch (e: Exception) {
        emptyList()
    }

    /** The app has saved these. One that grew meanwhile stays. */
    @Synchronized
    fun taken(ctx: Context, nights: Map<String, Long>) {
        val left = waiting(ctx).filter { nights[it.optString("extId")] != it.optLong("ts") }
        prefs(ctx).edit().putString("waiting", JSONArray(left).toString()).apply()
    }

    // ---- The message ----

    /** The morning question about this night (web/src/lib/notify.ts) isn't needed: it's in. */
    private fun dropAsk(ctx: Context) {
        try {
            val asks = JSONArray(prefs(ctx).getString("asks", "[]"))
            for (i in 0 until asks.length()) {
                val a = asks.getJSONObject(i)
                if (a.optString("day") != StepAlerts.today()) continue
                val id = a.getInt("id")
                NotificationManagerCompat.from(ctx).cancel(id)
                val timed = Intent().setClassName(ctx, "com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher")
                val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
                PendingIntent.getBroadcast(ctx, id, timed, PendingIntent.FLAG_NO_CREATE or mutable)?.let {
                    ctx.getSystemService(AlarmManager::class.java)?.cancel(it)
                }
            }
        } catch (e: Exception) {
            // Asked anyway: answering it changes nothing that was measured.
        }
    }

    /** "7h 12m, 20 min more than usual", once a day, a little after they're up. Returns the wait when it's too early. */
    @SuppressLint("MissingPermission")
    private fun say(ctx: Context, now: Long): Long? {
        val night = today(ctx) ?: return null
        val p = prefs(ctx)
        val day = StepAlerts.today()
        if (p.getString("said", "") == day) return null
        val d = Widgets.data(ctx) ?: return null
        val sleep = d.optJSONObject("sleep") ?: return null
        if (!sleep.optBoolean("morning")) return null
        val at = SleepNights.sayAt(night.wake, now) ?: return null
        if (at > now) return at - now
        p.edit().putString("said", day).apply()
        // Open, the app says it itself. Logged already, there's nothing to say.
        if (SmsReceiver.visible || (Widgets.fresh(d) && !sleep.isNull("last"))) return null
        try {
            val nm = NotificationManagerCompat.from(ctx)
            if (!nm.areNotificationsEnabled()) return null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val ch = NotificationChannel(CHANNEL, Widgets.t(d, "sleep").ifEmpty { "Sleep" }, NotificationManager.IMPORTANCE_DEFAULT)
                ctx.getSystemService(NotificationManager::class.java)?.createNotificationChannel(ch)
            }
            val open = Intent(ctx, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse("orbit://open/sleep"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            val body = line(night, d, sleep)
            nm.notify(
                5100,
                NotificationCompat.Builder(ctx, CHANNEL)
                    .setSmallIcon(R.drawable.ic_stat_orbit)
                    .setContentTitle(Widgets.t(d, "goodMorning"))
                    .setContentText(body)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                    .setAutoCancel(true)
                    .setContentIntent(PendingIntent.getActivity(ctx, 5100, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
                    .build()
            )
        } catch (e: SecurityException) {
            // Notifications refused on Android 13+.
        } catch (e: Exception) {
            // Never let a message take down the check.
        }
        return null
    }

    /** web/src/lib/nights.ts, nightLine. */
    private fun line(n: SleepNights.Night, d: JSONObject, sleep: JSONObject): String {
        val time = Widgets.hm(d, n.hours)
        if (sleep.isNull("usual")) return Widgets.t(d, if (n.measured) "nightAsleep" else "nightInBed").replace("{time}", time)
        val diff = ((n.hours - sleep.optDouble("usual")) * 60).roundToInt()
        val by = abs(diff)
        if (by < 5) return Widgets.t(d, "nightSame").replace("{time}", time)
        val much = when {
            by < 60 -> Widgets.t(d, "min").replace("{n}", Widgets.num(d, by.toLong()))
            by % 60 == 0 -> Widgets.t(d, "h").replace("{h}", Widgets.num(d, by / 60L))
            else -> Widgets.hm(d, by / 60.0)
        }
        return Widgets.t(d, if (diff > 0) "nightMore" else "nightLess").replace("{time}", time).replace("{more}", much).replace("{less}", much)
    }
}
