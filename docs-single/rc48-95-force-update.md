# RC48.95 Windows Force Update

In QR Admin, open Software Updates, choose a signed Windows release, choose **Force Update**, select the terminals and confirm. Use a property-wide Super Admin account and complete identity verification. Immediate delivery and automatic updates must be enabled. The audit history records the actor, target, devices and force flag.

The updater wakes connected terminals after the assignment commits. Offline devices receive it when they reconnect. Windows verifies the signed target and recovery packages. A running RC48.95 or newer POS can start its 60-second warning without two minutes of inactivity. Older installed clients still need their normal idle interval or a normal exit for this first upgrade.

Finish transactions and return to Home or an empty order screen. Open tills, drafts, active dialogs, unsynced work and printing still prevent an automatic restart. A new job or loss of authorization cancels the countdown. The running POS starts its relaunch helper before closing. If POS was already closed, the Windows service does not open an interactive session.

Check the installed version and last contact on Software Updates. An assignment alone does not confirm installation. Pause a pending job to stop installation before it begins. After a failed installation, review diagnostics before retrying. A retry requires a new Force Update assignment to skip idle time again.
