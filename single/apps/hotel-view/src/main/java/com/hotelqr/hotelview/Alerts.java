package com.hotelqr.hotelview;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

public class Alerts extends FirebaseMessagingService {
  @Override
  public void onNewToken(String token) {
    if (new Data(this).pref.getBoolean("notify", false)) Watch.once(this);
  }

  @Override
  public void onMessageReceived(RemoteMessage message) {
    if ("owner".equals(message.getData().get("event"))
        && new Data(this).pref.getBoolean("notify", false)) Watch.once(this);
  }
}
