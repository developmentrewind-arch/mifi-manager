package com.mifimanager.m6studio;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.provider.Telephony;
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

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/**
 * Native Capacitor plugin for reading the Android device's SIM basic status
 * and real incoming SMS inbox messages (requires runtime READ_SMS permission).
 */
@CapacitorPlugin(
    name = "DeviceSms",
    permissions = {
        @Permission(
            alias = "sms",
            strings = { Manifest.permission.READ_SMS }
        )
    }
)
public class DeviceSmsPlugin extends Plugin {

    private String safePermissionState() {
        PermissionState state = getPermissionState("sms");
        return state != null ? state.toString() : "prompt";
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("state", safePermissionState());
        call.resolve(result);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("state", "granted");
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("sms", call, "smsPermissionCallback");
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        JSObject result = new JSObject();
        result.put("state", safePermissionState());
        call.resolve(result);
    }

    @PluginMethod
    public void getSimInfo(PluginCall call) {
        JSObject result = new JSObject();
        try {
            TelephonyManager tm = (TelephonyManager) getContext().getSystemService(Context.TELEPHONY_SERVICE);
            if (tm == null) {
                result.put("ready", false);
                result.put("carrier", "");
                result.put("plmn", "");
                result.put("mcc", "");
                result.put("mnc", "");
                result.put("simState", "unavailable");
                call.resolve(result);
                return;
            }

            int simStateCode = tm.getSimState();
            boolean ready = simStateCode == TelephonyManager.SIM_STATE_READY;
            String simOperatorName = tm.getSimOperatorName();
            String networkOperatorName = tm.getNetworkOperatorName();
            String carrier = (simOperatorName != null && !simOperatorName.trim().isEmpty())
                ? simOperatorName.trim()
                : (networkOperatorName != null ? networkOperatorName.trim() : "");

            String operatorCode = tm.getSimOperator();
            String mcc = "";
            String mnc = "";
            String plmn = "";
            if (operatorCode != null && operatorCode.length() >= 5) {
                mcc = operatorCode.substring(0, 3);
                mnc = operatorCode.substring(3);
                plmn = mcc + "-" + mnc;
            }

            String stateLabel;
            switch (simStateCode) {
                case TelephonyManager.SIM_STATE_READY:
                    stateLabel = "ready";
                    break;
                case TelephonyManager.SIM_STATE_ABSENT:
                    stateLabel = "absent";
                    break;
                case TelephonyManager.SIM_STATE_PIN_REQUIRED:
                case TelephonyManager.SIM_STATE_PUK_REQUIRED:
                case TelephonyManager.SIM_STATE_NETWORK_LOCKED:
                    stateLabel = "locked";
                    break;
                default:
                    stateLabel = "unknown";
                    break;
            }

            result.put("ready", ready);
            result.put("carrier", carrier);
            result.put("plmn", plmn);
            result.put("mcc", mcc);
            result.put("mnc", mnc);
            result.put("simState", stateLabel);
            call.resolve(result);
        } catch (Exception ex) {
            call.reject("Failed to read SIM info: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void getMessages(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("READ_SMS permission not granted");
            return;
        }

        Integer requestedLimit = call.getInt("limit", 50);
        int limit = Math.max(1, Math.min(200, requestedLimit != null ? requestedLimit : 50));

        String[] projection = new String[] {
            Telephony.Sms.Inbox._ID,
            Telephony.Sms.Inbox.ADDRESS,
            Telephony.Sms.Inbox.BODY,
            Telephony.Sms.Inbox.DATE,
            Telephony.Sms.Inbox.READ
        };

        JSArray messages = new JSArray();
        SimpleDateFormat formatter = new SimpleDateFormat("dd MMM yyyy, HH:mm", Locale.getDefault());
        ContentResolver resolver = getContext().getContentResolver();

        try (Cursor cursor = resolver.query(
            Telephony.Sms.Inbox.CONTENT_URI,
            projection,
            null,
            null,
            Telephony.Sms.Inbox.DATE + " DESC"
        )) {
            if (cursor != null) {
                int idIdx = cursor.getColumnIndex(Telephony.Sms.Inbox._ID);
                int addrIdx = cursor.getColumnIndex(Telephony.Sms.Inbox.ADDRESS);
                int bodyIdx = cursor.getColumnIndex(Telephony.Sms.Inbox.BODY);
                int dateIdx = cursor.getColumnIndex(Telephony.Sms.Inbox.DATE);
                int readIdx = cursor.getColumnIndex(Telephony.Sms.Inbox.READ);

                int count = 0;
                while (cursor.moveToNext() && count < limit) {
                    String id = idIdx >= 0 ? String.valueOf(cursor.getLong(idIdx)) : String.valueOf(count);
                    String sender = (addrIdx >= 0 && cursor.getString(addrIdx) != null)
                        ? cursor.getString(addrIdx)
                        : "Tidak diketahui";
                    String body = (bodyIdx >= 0 && cursor.getString(bodyIdx) != null)
                        ? cursor.getString(bodyIdx)
                        : "";
                    long dateMs = dateIdx >= 0 ? cursor.getLong(dateIdx) : 0L;
                    int readFlag = readIdx >= 0 ? cursor.getInt(readIdx) : 1;

                    JSObject item = new JSObject();
                    item.put("id", "android-" + id);
                    item.put("sender", sender);
                    item.put("content", body);
                    item.put("sortTime", dateMs);
                    item.put("timestamp", dateMs > 0 ? formatter.format(new Date(dateMs)) : "");
                    item.put("unread", readFlag == 0);
                    messages.put(item);
                    count++;
                }
            }

            JSObject result = new JSObject();
            result.put("messages", messages);
            call.resolve(result);
        } catch (SecurityException ex) {
            call.reject("Izin baca SMS ditolak oleh sistem Android.");
        } catch (Exception ex) {
            call.reject("Gagal membaca SMS: " + ex.getMessage());
        }
    }
}
