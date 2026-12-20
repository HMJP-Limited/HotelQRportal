package com.hotelqr.station;

import android.app.admin.DeviceAdminReceiver;
import android.app.admin.DevicePolicyManager;
import android.content.Context;
import android.content.Intent;

public final class Owner extends DeviceAdminReceiver {
    @Override public void onEnabled(Context c, Intent i) {
        DevicePolicyManager policy = c.getSystemService(DevicePolicyManager.class);
        if (policy.isDeviceOwnerApp(c.getPackageName())) {
            policy.setLockTaskPackages(getWho(c), new String[]{Install.APP, c.getPackageName()});
        }
    }
}
