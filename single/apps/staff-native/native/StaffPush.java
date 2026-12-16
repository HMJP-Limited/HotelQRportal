package com.hotelqr.staffnative;

import android.app.Activity;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.*;
import com.facebook.react.uimanager.ViewManager;
import com.google.firebase.messaging.FirebaseMessaging;
import java.lang.ref.WeakReference;
import java.util.Collections;
import java.util.List;

public final class StaffPush extends ReactContextBaseJavaModule {
    public static final class Package implements ReactPackage {
        @Override public List<NativeModule> createNativeModules(ReactApplicationContext ctx) {
            return Collections.singletonList(new StaffPush(ctx));
        }
        @Override public List<ViewManager> createViewManagers(ReactApplicationContext ctx) {
            return Collections.emptyList();
        }
    }

    private static volatile WeakReference<ReactApplicationContext> active = new WeakReference<>(null);
    private final ReactApplicationContext ctx;
    private Intent pending;
    private final BaseActivityEventListener listener = new BaseActivityEventListener() {
        @Override public void onNewIntent(Intent intent) {
            if (intent.hasExtra("staffEvent")) {
                synchronized (StaffPush.this) { pending = intent; }
                signal("staffOpened");
            }
        }
    };

    StaffPush(ReactApplicationContext context) {
        super(context);
        ctx = context;
        active = new WeakReference<>(ctx);
        ctx.addActivityEventListener(listener);
    }
    @Override public String getName() { return "StaffPush"; }
    @Override public void invalidate() {
        ctx.removeActivityEventListener(listener);
        if (active.get() == ctx) active.clear();
        super.invalidate();
    }

    static void signal(String name) {
        ReactApplicationContext context = active.get();
        if (context != null && context.hasActiveReactInstance()) context.emitDeviceEvent(name, null);
    }

    @ReactMethod public void token(Promise promise) {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful()) promise.resolve(task.getResult());
                else promise.reject("FCM_UNAVAILABLE", "Cannot register this phone with Firebase.");
            });
        } catch (RuntimeException e) {
            promise.reject("FCM_UNAVAILABLE", "Firebase is unavailable on this device.");
        }
    }
    @ReactMethod public void permitted(Promise promise) {
        StaffMessagingService.channels(ctx);
        promise.resolve(ctx.getSystemService(NotificationManager.class).areNotificationsEnabled());
    }
    @ReactMethod public synchronized void enable(boolean on) {
        ctx.getSharedPreferences("staffAlerts", Context.MODE_PRIVATE).edit().putBoolean("enabled", on).apply();
        if (!on) {
            ctx.getSystemService(NotificationManager.class).cancelAll();
            pending = null;
            Activity activity = ctx.getCurrentActivity();
            if (activity != null) activity.getIntent().removeExtra("staffEvent");
        }
    }
    @ReactMethod public void local(String kind, String outlet, String title, String body) {
        StaffMessagingService.post(ctx, kind, outlet, title, body);
    }
    @ReactMethod public synchronized void takeOpen(Promise promise) {
        Activity activity = ctx.getCurrentActivity();
        Intent intent = pending != null ? pending : (activity == null ? null : activity.getIntent());
        pending = null;
        if (intent == null || !intent.hasExtra("staffEvent")) { promise.resolve(null); return; }
        WritableMap data = Arguments.createMap();
        data.putString("event", intent.getStringExtra("staffEvent"));
        data.putString("outletId", intent.getStringExtra("staffOutlet"));
        data.putDouble("time", intent.getLongExtra("staffTime", 0));
        intent.removeExtra("staffEvent");
        promise.resolve(data);
    }
}
