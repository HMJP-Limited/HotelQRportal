package com.hotelqr.station;

import android.app.*;
import android.content.*;
import android.content.pm.*;

public final class Result extends BroadcastReceiver {
    @Override public void onReceive(Context c,Intent intent){
        int status=intent.getIntExtra(PackageInstaller.EXTRA_STATUS,PackageInstaller.STATUS_FAILURE);
        if(status==PackageInstaller.STATUS_PENDING_USER_ACTION){
            int id=intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID,-1);
            try{c.getPackageManager().getPackageInstaller().abandonSession(id);}catch(RuntimeException ignored){}
        }
        boolean ok=false;
        try{
            ok=status==PackageInstaller.STATUS_SUCCESS && c.getPackageManager().getPackageInfo(Install.APP,0)
                .versionName.equals(intent.getStringExtra("version"));
        }catch(PackageManager.NameNotFoundException ignored){}
        if(ok)Watch.arm(c,intent.getStringExtra("version"),false);
        finishUpdate(c,ok);
    }
    static void finishUpdate(Context c,boolean ok){
        c.getSystemService(NotificationManager.class).notify(24,Install.notice(c,ok?
            "Update installed. Sign in to verify station health.":"Update interrupted. Check the installed version."));
        Intent launch=c.getPackageManager().getLaunchIntentForPackage(Install.APP);
        if(launch!=null)c.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK|Intent.FLAG_ACTIVITY_CLEAR_TASK));
    }
}
