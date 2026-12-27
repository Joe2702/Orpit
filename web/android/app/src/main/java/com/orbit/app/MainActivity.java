package com.orbit.app;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.view.WindowCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    /**
     * Plugins that live in this app rather than in an npm package have to be
     * registered by hand, and before super.onCreate — the bridge builds its
     * plugin list there, and anything added afterwards is invisible to
     * JavaScript.
     */
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(OrbitSms.class);
        registerPlugin(OrbitLock.class);
        registerPlugin(OrbitSteps.class);
        registerPlugin(OrbitSleep.class);
        registerPlugin(OrbitText.class);
        registerPlugin(OrbitBars.class);
        registerPlugin(OrbitContacts.class);
        dropUsedLink(savedInstanceState);
        super.onCreate(savedInstanceState);
        drawUnderSystemBars();
    }

    /**
     * Android brings an app it had closed back with the link that first opened
     * it, from Recents or the plain icon: "Log sleep" opened again days after
     * the shortcut was used. A link that is new arrives in onNewIntent, so the
     * old one is dropped before the bridge reads it.
     */
    private void dropUsedLink(Bundle savedInstanceState) {
        Intent intent = getIntent();
        if (intent == null || intent.getData() == null) return;
        boolean fromRecents = (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (savedInstanceState == null && !fromRecents) return;
        setIntent(new Intent(intent).setData(null));
    }

    /**
     * The app takes the whole screen, as it does on an iPhone: the page runs
     * under the status bar and the gesture or button bar, and keeps its own
     * content clear of them with the safe-area insets. Android 15 and later
     * already work this way. Before 15 it has to be asked for, and only a
     * WebView from 140 on reports those insets to the page; with an older
     * one the app stays inside the bars as before, rather than under them
     * with nothing to tell it where they are.
     */
    private void drawUnderSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        if (webViewMajorVersion() < 140) return;
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(false);
            window.setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(attrs);
        }
    }

    private static int webViewMajorVersion() {
        try {
            PackageInfo info = WebView.getCurrentWebViewPackage();
            if (info == null || info.versionName == null) return 0;
            return Integer.parseInt(info.versionName.split("\\.")[0]);
        } catch (RuntimeException e) {
            return 0;
        }
    }

    /**
     * Refresh the home-screen widgets as the app leaves the foreground.
     *
     * They read what the web layer stores through the Preferences plugin, and
     * their own update period is capped at 30 minutes by the platform.
     * Backgrounding is the moment the stored numbers are freshest and the user
     * is most likely heading to their home screen, so it's the right trigger.
     */
    // public, not protected: Capacitor's BridgeActivity declares the lifecycle
    // methods public, and an override may not narrow access.
    @Override
    public void onResume() {
        super.onResume();
        SmsReceiver.visible = true;
    }

    @Override
    public void onPause() {
        super.onPause();
        SmsReceiver.visible = false;
        // Widgets.refreshAll never throws: a widget must not disturb the app.
        Widgets.refreshAll(this);
    }
}
