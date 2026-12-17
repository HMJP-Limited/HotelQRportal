# Direct Android notifications

Pilot 5 uses the Firebase Android SDK and HTTP v1. Android alerts require neither Expo Push Service nor an EAS account. Other app features still use Expo libraries and the local prebuild tool. Pilot 7 adds a direct APNs delivery path for iOS. See PILOT-7.md for provisioning and test requirements.

## Server

1. Enable the Firebase Cloud Messaging API for the Firebase project that owns the Android app. Give a dedicated service identity permission to send FCM messages in that project.
2. Mount its service account JSON as a read-only secret readable by the API process. Set FIREBASE_CREDENTIALS_FILE to its path inside the container and FIREBASE_PROJECT_ID to the matching project ID. Never bundle the service credential in the app, commit it, or put it in a public environment variable.
3. Restart the API. From the built API directory validate authorization without notifying anyone.

```sh
node --input-type=module -e "import {firebase} from './dist/realtime/firebase.js'; console.log(await firebase().send('',{event:'placed',outletId:'00000000-0000-4000-8000-000000000001'},true))"
```

Look for "accepted". A validation request does not verify delivery. Rotate credentials by replacing the mounted secret and recreating the API before retiring the old key. Without a configured sender the app keeps its in-app queue and foreground alerts.

## Build and verify

1. Register com.hotelqr.staffnative in the same project. Download the Android client google-services.json and set GOOGLE_SERVICES_JSON to its absolute path before running the local Android build in README.md. Rebuild whenever the Firebase project changes. Keep the existing signing identity for upgrades.
2. On Android with Google Play services, sign in, open the bell, turn alerts on and allow Android notifications. The initial sound check is local. Wait for "Push enabled". Check the three notification channels and do-not-disturb settings if sound is missing.
3. With the app in the background, trigger new orders, ready tickets and pending manual payments in a test outlet. Verify each on an authorized device and check another outlet receives nothing. Tap an alert and unlock to review the queue. Disable alerts and sign out to verify that the device stops receiving them. Android force-stop blocks delivery until the app is opened again.

The API selects active mobile sessions by role and outlet. Bar staff receive new-order alerts only for bar lines. Cashiers receive payment alerts. Only the event type and outlet ID travel through FCM. The API removes unregistered tokens and the app synchronizes registration at sign-in, token rotation and resume. Push is a short-lived signal, not the source of truth. Use the inbox and queue to reconcile missed alerts.
