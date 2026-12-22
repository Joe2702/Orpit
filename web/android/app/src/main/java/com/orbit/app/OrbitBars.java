package com.orbit.app;

import android.animation.ValueAnimator;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.view.View;
import android.webkit.WebView;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The colour behind the status bar and the gesture or button bar.
 *
 * With a WebView older than 140, Capacitor's SystemBars keeps the page inside
 * the bars by padding the view around it, and leaves the strips it opens in
 * the phone's own window colour: white in light mode, with the app's white
 * clock and battery icons lost on them. The view with the padding is painted
 * here in the app's colour instead. SystemBars repaints the window, never this
 * view, so the colour stays. With a newer WebView the page covers it.
 *
 * The last colour is kept, so the strips are right from the first frame. One
 * dimmed for a sheet or a question is not: the next launch won't have it open.
 */
@CapacitorPlugin(name = "OrbitBars")
public class OrbitBars extends Plugin {

    private static final String PREFS = "orbit_bars";
    private static final String KEY_COLOR = "color";
    /** As long as the page takes to dim. */
    private static final int FADE_MS = 200;

    private Integer shown;
    private ValueAnimator fade;

    @Override
    public void load() {
        SharedPreferences p = prefs();
        if (!p.contains(KEY_COLOR)) return;
        int last = p.getInt(KEY_COLOR, Color.BLACK);
        getBridge().executeOnMainThread(() -> paint(last));
    }

    @PluginMethod
    public void setColor(PluginCall call) {
        int color;
        try {
            color = Color.parseColor(call.getString("color", ""));
        } catch (RuntimeException e) {
            call.reject("Not a colour");
            return;
        }
        boolean keep = Boolean.TRUE.equals(call.getBoolean("keep", true));
        if (keep) prefs().edit().putInt(KEY_COLOR, color).apply();
        getBridge().executeOnMainThread(() -> {
            fadeTo(color);
            call.resolve();
        });
    }

    private void fadeTo(int color) {
        if (fade != null) fade.cancel();
        if (shown == null || shown == color) {
            paint(color);
            return;
        }
        fade = ValueAnimator.ofArgb(shown, color);
        fade.setDuration(FADE_MS);
        fade.addUpdateListener((a) -> paint((int) a.getAnimatedValue()));
        fade.start();
    }

    private void paint(int color) {
        shown = color;
        WebView web = getBridge().getWebView();
        if (web != null && web.getParent() instanceof View) ((View) web.getParent()).setBackgroundColor(color);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }
}
