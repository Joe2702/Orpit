package com.orbit.app

import android.Manifest
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/** The app's side of SleepWatch (web/src/lib/phoneSleep.ts). */
@CapacitorPlugin(
    name = "OrbitSleep",
    permissions = [Permission(alias = "activity", strings = [Manifest.permission.ACTIVITY_RECOGNITION])],
)
class OrbitSleep : Plugin() {
    /** Whether this phone can notice sleep by itself. */
    @PluginMethod
    fun available(call: PluginCall) {
        call.resolve(JSObject().put("available", SleepWatch.phoneCan(context)))
    }

    /** Ask for what noticing sleep needs: Android calls it physical activity. */
    @PluginMethod
    fun allow(call: PluginCall) {
        if (SleepWatch.phoneAllowed(context)) call.resolve(JSObject().put("granted", true))
        else requestPermissionForAlias("activity", call, "onActivity")
    }

    @PermissionCallback
    private fun onActivity(call: PluginCall) {
        call.resolve(JSObject().put("granted", SleepWatch.phoneAllowed(context)))
    }

    @PluginMethod
    fun configure(call: PluginCall) {
        try {
            SleepWatch.configure(
                context.applicationContext,
                health = call.getBoolean("health") ?: false,
                phone = call.getBoolean("phone") ?: false,
                apiBase = call.getString("apiBase") ?: "",
                token = call.getString("token"),
                asks = call.getArray("asks")?.toString() ?: "[]",
            )
        } catch (e: Exception) {
            // WorkManager not ready: the next configure tries again.
        }
        call.resolve()
    }

    /** The nights this phone noticed that the app hasn't saved yet. */
    @PluginMethod
    fun nights(call: PluginCall) {
        call.resolve(JSObject().put("nights", JSArray(SleepWatch.waiting(context))))
    }

    @PluginMethod
    fun taken(call: PluginCall) {
        val nights = call.getArray("nights") ?: JSArray()
        SleepWatch.taken(context, (0 until nights.length()).mapNotNull { nights.optJSONObject(it) }.associate { it.optString("extId") to it.optLong("ts") })
        call.resolve()
    }
}
