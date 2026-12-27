package com.hotelqr.station;

import android.app.NotificationManager;
import android.app.job.*;
import android.content.*;

public final class Healthy extends BroadcastReceiver {
    @Override public void onReceive(Context c,Intent intent){
        JobScheduler jobs=c.getSystemService(JobScheduler.class);
        JobInfo pending=jobs.getPendingJob(Watch.ID);
        String version=intent.getStringExtra("version");
        if(pending!=null && version!=null && version.equals(pending.getExtras().getString("version"))){
            jobs.cancel(Watch.ID);
            c.getSharedPreferences("rescue",0).edit().clear().commit();
            c.deleteFile("rescue.apk");
            c.getSystemService(NotificationManager.class).cancel(24);
        }
    }
}
