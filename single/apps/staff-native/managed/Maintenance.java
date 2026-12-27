package com.hotelqr.station;

import android.app.*;
import android.app.admin.DevicePolicyManager;
import android.content.*;
import android.content.pm.*;
import android.graphics.Color;
import android.os.Bundle;
import android.view.*;
import android.widget.*;
import java.io.File;
import java.text.DateFormat;
import java.util.Date;

/** Independent launcher for recovery. Never handles user credentials or staff databases. */
public final class Maintenance extends Activity {
    private static final int CONFIRM=28;
    private String report;
    private LinearLayout panel;
    private int dp(int v){return Math.round(v*getResources().getDisplayMetrics().density);}
    private TextView text(String message,int size,boolean title){
        TextView v=new TextView(this);
        v.setText(message);v.setTextSize(size);
        v.setTextColor(Color.parseColor(title?"#10382E":"#374F47"));
        v.setPadding(0,dp(8),0,dp(12));panel.addView(v);return v;
    }
    private void action(String label,View.OnClickListener handler){
        Button button=new Button(this);
        button.setText(label);button.setAllCaps(false);
        button.setOnClickListener(handler);
        button.setBackgroundTintList(android.content.res.ColorStateList.valueOf(Color.parseColor("#175C47")));
        button.setTextColor(Color.WHITE);
        panel.addView(button,new LinearLayout.LayoutParams(-1,dp(58)));
    }
    private boolean eligible(){
        SharedPreferences rescue=getSharedPreferences("rescue",0);
        try {
            PackageInfo info=getPackageManager().getPackageInfo(Install.APP,0);
            return getSystemService(DevicePolicyManager.class).isDeviceOwnerApp(getPackageName())
                && info.versionName.equals(rescue.getString("armed",null))
                && info.versionName.equals(rescue.getString("for",null))
                && new File(getFilesDir(),"rescue.apk").isFile()
                && rescue.getLong("build",0)>info.getLongVersionCode()
                && trusted();
        }catch(Exception e){return false;}
    }
    private boolean trusted(){
        return getPackageManager().checkSignatures(getPackageName(),Install.APP)==PackageManager.SIGNATURE_MATCH;
    }
    @Override protected void onResume(){
        super.onResume();
        ScrollView root=new ScrollView(this);root.setBackgroundColor(Color.parseColor("#F6F5EE"));
        panel=new LinearLayout(this);panel.setOrientation(LinearLayout.VERTICAL);
        int pad=dp(24);panel.setPadding(pad,pad,pad,pad);
        root.addView(panel);setContentView(root);
        text("HOTELQR   /   STATION   1.3",13,true);
        text("Station maintenance",27,true);
        String version="Staff is unavailable or signed by a different publisher";
        if(trusted())try{
            PackageInfo info=getPackageManager().getPackageInfo(Install.APP,0);
            version="Staff "+info.versionName+" ("+info.getLongVersionCode()+") · Matching signature";
        }catch(Exception ignored){}
        boolean managed=getSystemService(DevicePolicyManager.class).isDeviceOwnerApp(getPackageName());
        SharedPreferences status=getSharedPreferences("health",0);
        long last=status.getLong("last",0);
        String snapshot=last==0?"No previous diagnostic report":("Last check · "+DateFormat.getDateTimeInstance().format(new Date(last))+
            "\nPending work · "+status.getBoolean("pending",true)+"\nPrint review or active job · "+status.getBoolean("printing",true)+
            "\nOpen cashier shift · "+status.getBoolean("shift",true)+"\nNotifications permitted · "+status.getBoolean("alerts",false)+
            "\nPrinter routes checked · "+status.getInt("routes",0));
        report=version+"\n"+(managed?"Managed station":"Standard installation")+" · "+(getFilesDir().getUsableSpace()/1048576)+" MB free\n\n"+snapshot+
            "\n\n"+(eligible()?"Approved recovery package available":"No armed recovery package");
        text(report,16,false);
        text("These checks describe the last report. Keep local data intact. Never uninstall Staff to repair an update.",14,false);
        if(trusted())action("Open Staff",v->Start.launch(this));
        if(eligible())action("Recover failed update",v->{
            Intent unlock=getSystemService(KeyguardManager.class).createConfirmDeviceCredentialIntent("HotelQR Station","Authorize the staged recovery package");
            if(unlock==null){Toast.makeText(this,"Set a device lock first",Toast.LENGTH_LONG).show();return;}
            startActivityForResult(unlock,CONFIRM);
        });
        action("Share diagnostic report",v->startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,report),"Share report")));
        action("Open Android print settings",v->{
            try{startActivity(new Intent("android.settings.ACTION_PRINT_SETTINGS"));}catch(Exception e){Toast.makeText(this,"Print settings unavailable",Toast.LENGTH_SHORT).show();}
        });
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==CONFIRM&&result==RESULT_OK&&eligible())
            startForegroundService(new Intent(this,Install.class).setAction("com.hotelqr.station.RECOVER"));
    }
    public static final class Snapshot extends BroadcastReceiver {
        @Override public void onReceive(Context c,Intent i){
            SharedPreferences.Editor e=c.getSharedPreferences("health",0).edit().putLong("last",System.currentTimeMillis());
            for(String key:new String[]{"pending","printing","shift","alerts"})e.putBoolean(key,i.getBooleanExtra(key,false));
            e.putInt("routes",i.getIntExtra("routes",0)).apply();
        }
    }
    public static final class Start extends BroadcastReceiver {
        static void launch(Context c){
            Intent launch=c.getPackageManager().getLaunchIntentForPackage(Install.APP);
            if(launch!=null)c.startActivity(launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
        @Override public void onReceive(Context c,Intent i){
            if(Intent.ACTION_BOOT_COMPLETED.equals(i.getAction())&&c.getSystemService(DevicePolicyManager.class).isDeviceOwnerApp(c.getPackageName())
                && c.getPackageManager().checkSignatures(c.getPackageName(),Install.APP)==PackageManager.SIGNATURE_MATCH)launch(c);
        }
    }
}
