package com.hotelqr.station;

import android.app.NotificationManager;
import android.app.job.*;
import android.content.*;
import android.os.PersistableBundle;

// Survives replacement of Staff. Recovery must never erase local orders or downgrade data.
public final class Watch extends JobService {
    static final int ID=2301;
    static void arm(Context c,String version,boolean retry){
        PersistableBundle extras=new PersistableBundle();
        extras.putString("version",version);
        extras.putBoolean("retry",retry);
        int result=c.getSystemService(JobScheduler.class).schedule(
            new JobInfo.Builder(ID,new ComponentName(c,Watch.class)).setExtras(extras)
                .setMinimumLatency(120000).setOverrideDeadline(300000).build());
        if(result!=JobScheduler.RESULT_SUCCESS)warn(c);
    }
    static void warn(Context c){
        c.getSystemService(NotificationManager.class).notify(24,Install.notice(c,
            "Staff startup unconfirmed. Check the till and install the approved recovery release if needed."));
    }
    @Override public boolean onStartJob(JobParameters params){
        String version=params.getExtras().getString("version");
        try{
            if(!getPackageManager().getPackageInfo(Install.APP,0).versionName.equals(version))return false;
            Intent launch=getPackageManager().getLaunchIntentForPackage(Install.APP);
            if(launch!=null && !params.getExtras().getBoolean("retry")){
                arm(this,version,true);
                startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }else if(version.equals(getSharedPreferences("rescue",0).getString("armed",null))){
                startForegroundService(new Intent(this,Install.class).setAction("com.hotelqr.station.RECOVER"));
            }else warn(this);
        }catch(Exception e){warn(this);}
        return false;
    }
    @Override public boolean onStopJob(JobParameters params){return true;}
}
