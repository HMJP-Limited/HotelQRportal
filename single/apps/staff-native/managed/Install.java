package com.hotelqr.station;

import android.app.*;
import android.app.admin.DevicePolicyManager;
import android.content.*;
import android.content.pm.*;
import android.os.IBinder;
import android.os.Bundle;
import android.os.ResultReceiver;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.io.*;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;

/** Companion for enrolled tills. No network access, credentials or application data. */
public final class Install extends Service {
    static final String APP="com.hotelqr.staffnative";
    static final String CHANNEL="maintenance";
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public void onDestroy(){worker.shutdown();super.onDestroy();}
    static Notification notice(Context c,String text){
        return new Notification.Builder(c,CHANNEL).setSmallIcon(android.R.drawable.stat_sys_download_done)
            .setContentTitle("HotelQR Station").setContentText(text).build();
    }
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        getSystemService(NotificationManager.class).createNotificationChannel(
            new NotificationChannel(CHANNEL,"Staff updates",NotificationManager.IMPORTANCE_DEFAULT));
        startForeground(23,notice(this,"Verifying the approved staff update"));
        worker.execute(()->{
            try { install(intent); }
            catch(Exception e){
                ResultReceiver ready=intent==null?null:intent.getParcelableExtra("ready");
                if(ready!=null)ready.send(0,null);
                else Result.finishUpdate(this,false);
            }
            finally {stopSelf(startId);}
        });
        return START_NOT_STICKY;
    }
    private void install(Intent intent)throws Exception{
        DevicePolicyManager policy=getSystemService(DevicePolicyManager.class);
        PackageManager pm=getPackageManager();
        android.content.SharedPreferences backup=getSharedPreferences("rescue",0);
        boolean recover="com.hotelqr.station.RECOVER".equals(intent.getAction());
        File stored=new File(getFilesDir(),"rescue.apk");
        if(recover){
            String installed=pm.getPackageInfo(APP,0).versionName;
            if(!installed.equals(backup.getString("armed",null)) || !installed.equals(backup.getString("for",null)))throw new SecurityException();
            intent.putExtra("target",backup.getString("target",null)).putExtra("sha",backup.getString("sha",null));
            if(!backup.edit().clear().commit())throw new IOException();
        }
        if(!policy.isDeviceOwnerApp(getPackageName()) ||
            pm.checkSignatures(APP,getPackageName())!=PackageManager.SIGNATURE_MATCH ||
            (!recover && !"media".equals(intent.getData().getAuthority())))throw new SecurityException();
        File temp=File.createTempFile("approved",".apk",getCacheDir());
        try{
            MessageDigest hash=MessageDigest.getInstance("SHA-256");
            try(InputStream in=recover?new FileInputStream(stored):getContentResolver().openInputStream(intent.getData());
                FileOutputStream out=new FileOutputStream(temp)){
                byte[] buffer=new byte[65536];
                int n; long length=0;
                while((n=in.read(buffer))!=-1){
                    if((length+=n)>209715200L)throw new IOException();
                    hash.update(buffer,0,n); out.write(buffer,0,n);
                }
            }
            String digest=String.format("%064x",new java.math.BigInteger(1,hash.digest()));
            if(!digest.equals(intent.getStringExtra("sha")))throw new SecurityException();
            PackageInfo current=pm.getPackageInfo(APP,PackageManager.GET_SIGNING_CERTIFICATES);
            PackageInfo next=pm.getPackageArchiveInfo(temp.getPath(),PackageManager.GET_SIGNING_CERTIFICATES);
            if(next==null || !APP.equals(next.packageName) || !next.versionName.equals(intent.getStringExtra("target")) ||
                next.getLongVersionCode()<=current.getLongVersionCode() ||
                !Arrays.equals(next.signingInfo.getApkContentsSigners(),current.signingInfo.getApkContentsSigners()))
                throw new SecurityException();
            String protect=intent.getStringExtra("rescueFor");
            if(protect!=null){
                if(!temp.renameTo(stored))throw new IOException();
                if(!backup.edit().clear().putString("for",protect).putString("sha",digest).putString("target",next.versionName).putLong("build",next.getLongVersionCode()).commit())throw new IOException();
                ((ResultReceiver)intent.getParcelableExtra("ready")).send(2,null);
                return;
            }
            boolean paired=next.versionName.equals(backup.getString("for",null));
            if(paired && next.getLongVersionCode()>=backup.getLong("build",0))throw new SecurityException();
            if(!paired){backup.edit().clear().commit();stored.delete();}
            PackageInstaller installer=pm.getPackageInstaller();
            PackageInstaller.SessionParams params=new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
            params.setAppPackageName(APP);
            if(android.os.Build.VERSION.SDK_INT>=31)params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
            int id=installer.createSession(params);
            try(PackageInstaller.Session session=installer.openSession(id)){
                try(FileInputStream in=new FileInputStream(temp);OutputStream out=session.openWrite("base.apk",0,temp.length())){
                    byte[] b=new byte[65536];int n;
                    while((n=in.read(b))!=-1)out.write(b,0,n);
                    session.fsync(out);
                }
                // Pilot 23+ must still be idle after the installer has staged every byte.
                ResultReceiver ready=intent.getParcelableExtra("ready");
                if(ready!=null){
                    CountDownLatch answer=new CountDownLatch(1);
                    AtomicBoolean allowed=new AtomicBoolean(false);
                    Bundle message=new Bundle();
                    message.putParcelable("confirm",new ResultReceiver(null){
                        @Override protected void onReceiveResult(int code, Bundle data){
                            allowed.set(code==1);
                            answer.countDown();
                        }
                    });
                    ready.send(1,message);
                    if(!answer.await(15,TimeUnit.SECONDS) || !allowed.get())throw new IOException();
                }
                Intent result=new Intent(this,Result.class).putExtra("version",next.versionName);
                if(paired && !backup.edit().putString("armed",next.versionName).commit())throw new IOException();
                session.commit(PendingIntent.getBroadcast(this,id,result,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_MUTABLE).getIntentSender());
            }catch(Exception e){installer.abandonSession(id);throw e;}
        }finally{temp.delete();}
    }
}
