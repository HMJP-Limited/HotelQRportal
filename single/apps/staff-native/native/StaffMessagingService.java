package com.hotelqr.staffnative;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.UUID;

/** Data-only FCM messages allow a signed-out device to discard queued alerts. */
public final class StaffMessagingService extends FirebaseMessagingService {
    @Override public void onNewToken(String token) {
        StaffPush.signal("staffTokenChanged");
    }

    @Override public void onMessageReceived(RemoteMessage message) {
        if (!getSharedPreferences("staffAlerts", MODE_PRIVATE).getBoolean("enabled", false)) return;
        String event = message.getData().get("event");
        String outlet = message.getData().get("outletId");
        if (event == null || outlet == null) return;
        try {
            UUID.fromString(outlet);
        } catch (IllegalArgumentException ex) {
            return;
        }
        if (event.matches("probe-[0-9a-f-]{36}")) {
            post(this, event, outlet, "Firebase test", "Tap to acknowledge this test on your station.");
            return;
        }
        String title;
        switch (event) {
            case "amended": title = "Order amended"; break;
            case "cancelled": title = "Order cancelled"; break;
            case "placed": title = "New order"; break;
            case "payment": title = "Payment to verify"; break;
            case "ready": title = "Ready for collection"; break;
            case "dept-housekeeping": title = "Housekeeping request"; break;
            case "dept-laundry": title = "Laundry request"; break;
            case "dept-maintenance": title = "Maintenance request"; break;
            case "dept-reception": title = "Reception request"; break;
            case "dept-service": title = "Service request"; break;
            case "dept-cashier": title = "Cashier request"; break;
            case "dept-spa": title = "Spa request"; break;
            case "supervisor": title = "Supervisor review needed"; break;
            default: return;
        }
        String request=message.getData().get("requestId");
        String team=message.getData().get("department");
        String route=team!=null && team.matches("custom-[a-z][a-z0-9-]{1,28}") && event.equals("dept-service") ? team : null;
        post(this,event,outlet,title,"Open HotelQR Staff to review your queue.",request!=null && request.matches("[a-f0-9-]{36}")?request:null,route);
        StaffPush.signal("staffAlert");
    }

    private static String tr(Context ctx, String key) {
        return ctx.getSharedPreferences("staffStrings", MODE_PRIVATE).getString(key, key);
    }

    static void channels(Context ctx) {
        if (android.os.Build.VERSION.SDK_INT < 26) return;
        NotificationManager manager = ctx.getSystemService(NotificationManager.class);
        String[][] channels = {{"amended","Order amendments"},{"cancelled","Order cancellations"},{"placed", "New orders"}, {"ready", "Ready for collection"}, {"payment", "Payment review"}, {"supervisor", "Supervisor alerts"}, {"dept-housekeeping", "Housekeeping requests"}, {"dept-laundry", "Laundry requests"}, {"dept-maintenance", "Maintenance requests"}, {"dept-reception", "Reception requests"}, {"dept-service", "Service requests"}, {"dept-cashier", "Cashier requests"}, {"dept-spa", "Spa requests"}};
        for (String[] row : channels) {
            NotificationChannel channel = new NotificationChannel(row[0], tr(ctx, row[1]), NotificationManager.IMPORTANCE_HIGH);
            channel.enableVibration(true);
            channel.setVibrationPattern(switch (row[0]) {
                case "ready" -> new long[]{0, 300};
                case "payment" -> new long[]{0, 120, 100, 350};
                case "supervisor" -> new long[]{0, 250, 100, 250, 100, 250};
                default -> new long[]{0, 200, 100, 200};
            });
            manager.createNotificationChannel(channel);
        }
    }

    @SuppressWarnings("deprecation")
    static void post(Context ctx, String kind, String outlet, String title, String body) { post(ctx,kind,outlet,title,body,null,null); }
    @SuppressWarnings("deprecation")
    static void post(Context ctx,String kind,String outlet,String title,String body,String request,String route) {
        NotificationManager manager = ctx.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        channels(ctx);
        int id = request==null ? UUID.randomUUID().hashCode() : (outlet+request).hashCode();
        Intent intent = new Intent(ctx, MainActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("staffEvent", request==null ? kind : kind+":"+request).putExtra("staffOutlet", outlet)
            .putExtra("staffTime", System.currentTimeMillis());
        PendingIntent open = PendingIntent.getActivity(ctx, id, intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        String selected=kind.startsWith("probe-")?"placed":kind;
        if(route!=null && android.os.Build.VERSION.SDK_INT>=26){
            selected=route+"-"+outlet;
            String label=route.substring(7).replace('-',' ');
            manager.createNotificationChannel(new NotificationChannel(selected,label+" · "+outlet.substring(0,6),NotificationManager.IMPORTANCE_HIGH));
            title=tr(ctx,title)+" · "+label;
        }
        Notification.Builder builder = android.os.Build.VERSION.SDK_INT >= 26
            ? new Notification.Builder(ctx,selected)
            : new Notification.Builder(ctx).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        manager.notify(id, builder.setGroup("hotelqr."+outlet+"."+kind).setSmallIcon(R.drawable.staff_alert)
            .setContentTitle(tr(ctx, title)).setContentText(tr(ctx, body))
            .setColor(0xff195545).setCategory(Notification.CATEGORY_EVENT)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setContentIntent(open).setAutoCancel(true).build());
    }
}
