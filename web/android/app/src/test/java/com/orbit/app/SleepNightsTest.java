package com.orbit.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

import kotlin.Pair;

import org.junit.Test;

/** The background check puts a night together as the app does (web/src/__tests__/healthSync.test.ts). */
public class SleepNightsTest {
    private static final ZoneId CAIRO = ZoneId.of("Africa/Cairo");
    private static final SleepNights N = SleepNights.INSTANCE;

    private static long at(int day, int h, int m) {
        return LocalDateTime.of(2026, 11, day, h, m).atZone(CAIRO).toInstant().toEpochMilli();
    }

    private static Pair<Long, Long> slept(long a, long b) {
        return new Pair<>(a, b);
    }

    private static SleepNights.Stretch stage(char kind, long a, long b) {
        return new SleepNights.Stretch(kind, a, b);
    }

    @Test
    public void aWatchNightCountsTheTimeAsleep() {
        List<SleepNights.Stretch> s = Arrays.asList(
            stage('l', at(9, 23, 30), at(10, 1, 0)), stage('d', at(10, 1, 0), at(10, 2, 30)),
            stage('a', at(10, 2, 30), at(10, 2, 50)), stage('r', at(10, 2, 50), at(10, 4, 20)),
            stage('l', at(10, 4, 20), at(10, 7, 0)));
        SleepNights.Night n = N.fromSession("abc", "Fitbit", at(9, 23, 30), at(10, 7, 0), s, CAIRO);
        assertEquals("hc:abc", n.getExtId());
        assertEquals(7.17, n.getHours(), 0.001);
        assertFalse(n.getNap());
        assertEquals(90, n.getStages().getDeep());
        assertEquals(1, n.getStages().getWakes());
        assertEquals(5, n.getStages().getSegs().size());
        assertTrue(n.getQuality() >= 8);
    }

    @Test
    public void shortOnesAreANapOrNothing() {
        assertTrue(N.fromSession("a", "Fitbit", at(10, 14, 0), at(10, 14, 45), Collections.emptyList(), CAIRO).getNap());
        assertNull(N.fromSession("b", "Fitbit", at(10, 1, 0), at(10, 3, 0), Collections.emptyList(), CAIRO));
    }

    @Test
    public void thePhonesStretchesMakeOneNight() {
        List<SleepNights.Night> got = N.fromPhone(Arrays.asList(
            slept(at(10, 4, 0), at(10, 7, 15)), slept(at(9, 23, 45), at(10, 3, 30)),
            // The same stretch, sent again a little longer.
            slept(at(10, 4, 0), at(10, 7, 30)),
            // On the table all afternoon.
            slept(at(10, 14, 0), at(10, 17, 0))), "Phone", CAIRO);
        assertEquals(1, got.size());
        SleepNights.Night n = got.get(0);
        assertEquals("ph:2026-11-10", n.getExtId());
        assertEquals(7.25, n.getHours(), 0.001);
        assertEquals(at(9, 23, 45), n.getBed());
        assertEquals(at(10, 7, 30), n.getWake());
        assertFalse(n.getMeasured());
        assertNull(n.getQuality());
    }

    @Test
    public void aMeasuredNightComesFirstAndAGuessNeverReplacesIt() {
        SleepNights.Night guess = N.fromPhone(Collections.singletonList(slept(at(9, 22, 0), at(10, 7, 0))), "Phone", CAIRO).get(0);
        SleepNights.Night watch = N.fromSession("w", "Oura", at(9, 23, 0), at(10, 6, 30), Collections.emptyList(), CAIRO);
        assertEquals("hc:w", N.lastNight(Arrays.asList(guess, watch), at(10, 8, 0), CAIRO).getExtId());
        assertTrue(N.isNews(guess, watch, CAIRO));
        assertFalse(N.isNews(watch, guess, CAIRO));
        assertFalse(N.isNews(watch, watch, CAIRO));
        // Yesterday's isn't last night any more.
        assertNull(N.lastNight(Arrays.asList(guess, watch), at(11, 8, 0), CAIRO));
    }

    @Test
    public void theMessageWaitsALittleAndNotTooLong() {
        long woke = at(10, 7, 0);
        assertEquals(Long.valueOf(at(10, 7, 20)), N.sayAt(woke, at(10, 7, 5)));
        assertEquals(Long.valueOf(at(10, 7, 20)), N.sayAt(woke, at(10, 11, 0)));
        assertNull(N.sayAt(woke, at(10, 16, 0)));
    }
}
