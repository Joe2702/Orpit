package com.orbit.app;

import android.webkit.WebView;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The phone's text size, handed to the web layer to apply itself.
 *
 * Left alone, the WebView scales text with the system font size through its
 * text zoom, and its text autosizing enlarges some blocks and not others, so
 * a row's title can grow while the figure beside it doesn't. Orpit takes that
 * over: the WebView's zoom stays at 100%, and web/src/lib/textScale.ts reads
 * the system scale from here and applies it to the whole layout at once.
 */
@CapacitorPlugin(name = "OrbitText")
public class OrbitText extends Plugin {

    @Override
    public void load() {
        getActivity().runOnUiThread(() -> {
            WebView web = getBridge().getWebView();
            if (web != null) web.getSettings().setTextZoom(100);
        });
    }

    /** Settings › Display › Font size, as a factor: 1 is the default, 1.3 is 130%. */
    @PluginMethod
    public void fontScale(PluginCall call) {
        JSObject out = new JSObject();
        out.put("fontScale", getContext().getResources().getConfiguration().fontScale);
        call.resolve(out);
    }
}
