package com.orbit.app

import java.time.Instant
import java.time.ZoneId
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.roundToLong

/**
 * A night put together on the phone, by the same rules as the app
 * (web/src/lib/health.ts and nights.ts), so the one the background check
 * saves and the one the app reads later are the same night. Nothing here
 * touches Android, so it can be tested on its own.
 */
object SleepNights {
    private const val MINUTE = 60_000L
    private const val HOUR = 60 * MINUTE

    /** 'd'eep, 'r'em, 'l'ight (or just asleep), 'a'wake. */
    data class Stretch(val kind: Char, val from: Long, val to: Long) {
        /** Whole minutes, as the app is given them. */
        val minutes: Long get() = max(0, (to - from) / MINUTE)
    }

    data class Seg(val at: Int, val min: Int, val kind: Char)
    data class Stages(val deep: Int, val rem: Int, val light: Int, val awake: Int, val wakes: Int, val segs: List<Seg>)

    data class Night(
        val extId: String,
        val source: String,
        val hours: Double,
        /** Estimated from the stages; null when there's nothing to go on. */
        val quality: Int?,
        val bed: Long,
        val wake: Long,
        val nap: Boolean,
        /** Whether a watch or a sleep app measured it, rather than the phone working it out. */
        val measured: Boolean,
        val stages: Stages?,
    )

    fun hourOf(ms: Long, zone: ZoneId): Double {
        val t = Instant.ofEpochMilli(ms).atZone(zone)
        return t.hour + t.minute / 60.0
    }

    fun dayOf(ms: Long, zone: ZoneId): String = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate().toString()

    /** A short sleep begun in the daytime (nights.ts, isNap). */
    fun isNap(hours: Double, bedH: Double): Boolean = hours < 4 && bedH >= 9 && bedH < 20

    private fun round2(v: Double) = (v * 100).roundToLong() / 100.0

    /** A Health Connect session as a night or a nap (health.ts, nightFrom); null when it's too short to be either. */
    fun fromSession(id: String, source: String, start: Long, end: Long, stages: List<Stretch>, zone: ZoneId): Night? {
        if (id.isEmpty() || end <= start) return null
        val staged = stages.filter { it.kind != 'a' }.sumOf { it.minutes }
        val asleep = if (staged > 0) staged.toDouble() else (end - start) / MINUTE.toDouble()
        val nap = isNap(asleep / 60, hourOf(start, zone))
        if (asleep < (if (nap) 20 else 180)) return null
        return Night("hc:$id", source, round2(asleep / 60), quality(asleep, stages), start, end, nap, true, stagesOf(stages, start))
    }

    /** health.ts, estimateQuality. */
    fun quality(asleepMin: Double, stages: List<Stretch>): Int {
        val h = asleepMin / 60
        val length = when {
            h in 7.0..9.0 -> 1.0
            h < 7 -> ((h - 4) / 3).coerceIn(0.0, 1.0)
            else -> (1 - (h - 9) / 3).coerceIn(0.6, 1.0)
        }
        val awake = stages.filter { it.kind == 'a' }.sumOf { it.minutes }.toDouble()
        val asleep = stages.filter { it.kind != 'a' }.sumOf { it.minutes }.toDouble()
        val restorative = stages.filter { it.kind == 'd' || it.kind == 'r' }.sumOf { it.minutes }.toDouble()
        if (asleep == 0.0) return (3 + 6 * length).roundToInt().coerceIn(1, 10)
        val efficiency = ((asleep / (asleep + awake) - 0.75) / 0.2).coerceIn(0.0, 1.0)
        val depth = if (restorative > 0) (restorative / asleep / 0.4).coerceIn(0.0, 1.0) else length
        return (1 + 9 * (0.45 * length + 0.3 * efficiency + 0.25 * depth)).roundToInt().coerceIn(1, 10)
    }

    /** health.ts, stagesOf: the minutes of each stage and the order they came in, from [start]. */
    fun stagesOf(stages: List<Stretch>, start: Long): Stages? {
        if (stages.none { it.kind == 'd' || it.kind == 'r' }) return null
        val segs = mutableListOf<Seg>()
        for (s in stages.sortedBy { it.from }) {
            val len = s.minutes.toInt()
            if (len <= 0) continue
            val at = ((s.from - start) / MINUTE.toDouble()).roundToInt()
            val last = segs.lastOrNull()
            if (last != null && last.kind == s.kind && at - (last.at + last.min) <= 1) {
                segs[segs.size - 1] = last.copy(min = max(last.min, at + len - last.at))
            } else segs.add(Seg(max(0, at), len, s.kind))
        }
        fun of(kind: Char) = stages.filter { it.kind == kind }.sumOf { it.minutes }.toInt()
        val wakes = segs.withIndex().count { (i, g) -> g.kind == 'a' && g.min >= 5 && i > 0 && i < segs.size - 1 }
        return Stages(of('d'), of('r'), of('l'), of('a'), wakes, segs.take(160))
    }

    /**
     * The nights in what the phone noticed by itself: each stretch it thinks
     * they were asleep, put together where they were up for less than an hour
     * and a half. One a day, the longest. Never a nap: a phone lying on a
     * table all afternoon looks much the same.
     */
    fun fromPhone(stretches: List<Pair<Long, Long>>, source: String, zone: ZoneId): List<Night> {
        val nights = mutableListOf<Night>()
        var from = 0L
        var to = 0L
        var asleep = 0L
        fun close() {
            val hours = asleep / HOUR.toDouble()
            if (asleep >= 3 * HOUR && !isNap(hours, hourOf(from, zone)))
                nights.add(Night("ph:${dayOf(to, zone)}", source, round2(hours), null, from, to, false, false, null))
        }
        for ((a, b) in stretches.filter { it.second > it.first }.sortedBy { it.first }) {
            if (asleep > 0 && a - to <= 90 * MINUTE) {
                // The same stretch can be sent again, longer: only what's new counts.
                asleep += max(0, b - max(a, to))
                to = max(to, b)
            } else {
                close()
                from = a
                to = b
                asleep = b - a
            }
        }
        close()
        return nights.groupBy { it.extId }.values.map { day -> day.maxBy { it.hours } }
    }

    /** Last night: the longest that ended today, a measured one first. */
    fun lastNight(nights: List<Night>, now: Long, zone: ZoneId): Night? {
        val today = dayOf(now, zone)
        return nights.filter { !it.nap && it.wake <= now + 10 * MINUTE && dayOf(it.wake, zone) == today }
            .maxWithOrNull(compareBy({ it.measured }, { it.hours }))
    }

    /** Whether [b] tells something [a] didn't: another night, a measured one for a guess, or the same one grown. */
    fun isNews(a: Night?, b: Night, zone: ZoneId): Boolean {
        if (a == null || dayOf(a.wake, zone) != dayOf(b.wake, zone)) return true
        if (a.measured != b.measured) return b.measured
        return if (a.extId == b.extId) b.hours != a.hours || b.wake != a.wake else b.hours > a.hours
    }

    /** When to say how it went: twenty minutes after they woke, while it's still news. Null once it isn't. */
    fun sayAt(wake: Long, now: Long): Long? = if (now - wake > 8 * HOUR) null else wake + 20 * MINUTE
}
