package com.orbit.app;

import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.ContactsContract.Data;
import android.provider.Settings;
import android.telephony.TelephonyManager;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * The phone's contacts, for finding friends already on Orpit. Used by
 * web/src/lib/contacts.ts, only when someone taps to find friends there.
 *
 * read() asks Android's own question the first time and answers with names,
 * numbers and addresses, and the country a number written without its code
 * belongs to. Nothing is kept here: the page looks them up once and lets them
 * go.
 */
@CapacitorPlugin(
    name = "OrbitContacts",
    permissions = { @Permission(alias = OrbitContacts.CONTACTS, strings = { "android.permission.READ_CONTACTS" }) }
)
public class OrbitContacts extends Plugin {

    static final String CONTACTS = "contacts";

    /** More than an address book holds; a ceiling so a broken one can't hang the app. */
    private static final int MAX_ROWS = 20_000;

    @PluginMethod
    public void read(PluginCall call) {
        if (getPermissionState(CONTACTS) == PermissionState.GRANTED) send(call);
        else requestPermissionForAlias(CONTACTS, call, "answered");
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        if (getPermissionState(CONTACTS) == PermissionState.GRANTED) {
            send(call);
            return;
        }
        JSObject out = new JSObject();
        out.put("denied", true);
        call.resolve(out);
    }

    /** Orpit's page in the phone's settings, for someone who said no and changed their mind. */
    @PluginMethod
    public void settings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }

    private static final class Person {
        String name = "";
        final JSArray phones = new JSArray();
        final JSArray emails = new JSArray();
    }

    /** Off the main thread: Capacitor runs plugin methods on its own, but answers to a question on the main one. */
    private void send(PluginCall call) {
        getBridge().execute(() -> {
            try {
                JSObject out = new JSObject();
                out.put("people", people());
                out.put("region", region());
                call.resolve(out);
            } catch (RuntimeException e) {
                call.reject(e.getMessage() == null ? "contacts" : e.getMessage());
            }
        });
    }

    private JSArray people() {
        Map<Long, Person> byId = new LinkedHashMap<>();
        // Phone and Email keep what was typed in the same column (DATA1).
        String[] cols = { Data.CONTACT_ID, Data.DISPLAY_NAME_PRIMARY, Data.MIMETYPE, Data.DATA1 };
        String where = Data.MIMETYPE + " IN (?, ?)";
        String[] kinds = { Phone.CONTENT_ITEM_TYPE, Email.CONTENT_ITEM_TYPE };
        try (Cursor c = getContext().getContentResolver().query(Data.CONTENT_URI, cols, where, kinds, null)) {
            int rows = 0;
            while (c != null && c.moveToNext() && rows++ < MAX_ROWS) {
                String value = c.getString(3);
                if (value == null || value.trim().isEmpty()) continue;
                Person p = byId.get(c.getLong(0));
                if (p == null) byId.put(c.getLong(0), p = new Person());
                if (c.getString(1) != null) p.name = c.getString(1);
                (Phone.CONTENT_ITEM_TYPE.equals(c.getString(2)) ? p.phones : p.emails).put(value);
            }
        }
        JSArray list = new JSArray();
        for (Person p : byId.values()) {
            JSObject o = new JSObject();
            o.put("name", p.name);
            o.put("phones", p.phones);
            o.put("emails", p.emails);
            list.put(o);
        }
        return list;
    }

    /** The SIM's country, which is where numbers saved without a code are from; else the network's, else the phone's own. */
    private String region() {
        TelephonyManager tm = (TelephonyManager) getContext().getSystemService(Context.TELEPHONY_SERVICE);
        String iso = tm == null ? "" : tm.getSimCountryIso();
        if (iso == null || iso.isEmpty()) iso = tm == null ? "" : tm.getNetworkCountryIso();
        if (iso == null || iso.isEmpty()) iso = Locale.getDefault().getCountry();
        return iso.toUpperCase(Locale.ROOT);
    }
}
