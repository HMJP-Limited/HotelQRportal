# HotelQR POS 1.0.0-rc.32 · Windows x64 test guide

**HotelQR POS opens staff sign-in.** After authentication, orders and payments are live. Use an authorized pilot outlet for transactions. Cashier testing requires an approved terminal and the cashier role.

## Choose the Windows edition

Use Standard on supported Windows x64 computers. Legacy is a temporary compatibility pilot for Windows 7 SP1 x64 with SHA-2 support, .NET Framework 4.8, PowerShell 5.1 and working TLS 1.2. Windows 7 and Electron 22 are out of support. Test Legacy in isolation. Verify the printer, manual lock and the available sign-in options before considering any operational use.

The first Legacy install is manual, including on PCs where Standard setup completed but the app failed to start. Close POS everywhere and run the Legacy installer interactively as administrator so it replaces the update service. Release approvals and rollback stay within one edition. RC26 Legacy is the first baseline and has no earlier Legacy release to restore.

## Test the RC31 to RC32 update on an approved till

1. Finish the cashier shift and clear pending work and print jobs. Record the current version and selected order sound. Use the update service for this test so it can prepare the recovery copy.
2. In [QR Admin → Software Updates](https://qr-admin.ternopildew.ltd.ng/software/updates), choose the matching RC32 edition and **As soon as safe**. Select only the pilot till and confirm **Approve update** with MFA.
3. On the till, choose **Check for updates** and **Start update** if offered. Wait for verification and select **Close POS and install**. Reopen POS and check the version, terminal approval and sign-in.
4. On an idle test till, disconnect the network. Confirm the branded offline notice before sign-in and the connection indicator during a session. Restore the network and check that the next automatic retry succeeds. The retry interval is five seconds. Never use live payments for the outage test.
5. Check full product photos at 1024 × 768. Open **Incoming orders** with F9, enable sound if needed, and use **Test sound** to preview options 01 through 40. Confirm the previous choice was retained and a new choice persists after relaunch.
6. In QR Admin choose **Roll back** for the test till. Let the service verify the recovery installer and close POS when prompted. Confirm RC29 opens and reports back to QR Admin, then repeat the approved upgrade to RC32.

## Install once per POS computer

The installer requires a Windows administrator. Daily operators use standard Windows accounts. Registration is shared across this computer's Windows profiles for the same hotel. Every operator must sign in to HotelQR individually. Keep the Windows machine under hotel control.

1. Reconcile held and queued orders, print jobs and the drawer. Sign out and close POS in every Windows session. For an RC4 migration, uninstall old per-user copies from their original Windows accounts and unpin old shortcuts. Preserve their encrypted profiles for recovery. Local drafts and pending work are not migrated. Retire the corresponding old terminal approvals in QR Admin.
2. Check the setup ZIP against the SHA-256 digest provided separately. Ask hotel IT to approve the [certificate chain](updates/README.md). Extract the entire ZIP locally.
3. Right-click **Install-HotelQR.cmd** and select **Run as administrator**. Confirm trust and finish setup. The installer does not launch a cashier session as administrator. On each profile use **HotelQR POS** from Start or the desktop. The common executable is `C:\Program Files\HotelQR POS\HotelQR POS.exe`.
4. Sign in with an authorized staff account. Match the new computer code in [QR Admin → POS Terminals](https://qr-admin.ternopildew.ltd.ng/access/terminals), directly below Staff Management. Choose the correct property, terminal name, outlet and **Pilot and stable**. Use **Automatic** for mixed roles. Confirm with owner MFA. This is a new registration even if RC4 was already approved.
5. Sign in again. Reconcile and sign out before changing operators. If the till is outlet-restricted, every assignment on the staff account must match that outlet. Keep offline cash queueing off during the pilot.

## Verify shared approval before use

- In a second standard Windows profile, launch the same Program Files app. It should request fresh staff credentials. Use another authorized staff account for the same property and outlet. Verify access with the original approval, the correct role-specific workspace, no other operator's history and no duplicate terminal in QR Admin.
- If a different code appears, check the executable path, Windows profile shortcuts and selected property. Stop and investigate before approving a second device. Install any printer queue under the same name for all operators.
- On a test property, block the terminal and confirm every active profile loses access. Verify a different computer requires its own approval. Never clone an already registered installation into a deployment image.
- For future in-place updates, have the owner approve the release in Software Updates. Close POS in every session after reconciliation and leave Windows on. Uninstalling removes the computer registration. Reinstallation or reimaging requires fresh approval. Revoke the old registration before disposal.

## Acceptance checks

| Test                  | Expected result                                                                                                                                                                                                                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Windowed layout       | Only the current Order, Tables or Till shortcut is highlighted. At 1024 × 768 the cashier controls and receipt lookup fit above the taskbar without F11. The manual payment queue uses Previous and Next.                                          |
| Cash                  | Find a bill, check its full number, apply the amount and enter the tender. Check change before recording the collection. Reconcile the drawer at close.                                                                                            |
| Bank transfer and POS | Verify bank credit or an approved terminal receipt before confirmation. Enter the matching amount and reference. A terminal request alone does not confirm payment.                                                                                |
| Receipts              | Test a bill, paid receipt and a marked reprint on the actual printer. Check paper width, cut, amounts and drawer behavior. A submitted job confirms spooler acceptance only.                                                                       |
| Browser sign-in       | Start sign-in from POS. In the staff website use the enabled method, confirm the account, then allow Windows to return to HotelQR POS. Finish promptly. A grant expires after 60 seconds. Never approve an unsolicited prompt.                     |
| Access                | Lock Windows, sleep and resume, and test the configured idle and maximum session limits. Expect fresh sign-in. Switch operators and confirm saved drafts, held orders and print history stay separate. Test blocking a pilot terminal in QR Admin. |
| Alerts                | Check a new order, ready order and outstanding payment with the applicable roles. Mark read and verify the corresponding mobile alert after synchronization. Test sound and taskbar attention with POS running.                                    |
| Interruptions         | In an isolated test environment, restore the network after a failed submission. Confirm one order, one payment and one receipt before proceeding. Check the QR scanner, printer, keyboard and touch input.                                         |

## Rollout decision

Keep this build in the pilot channel until Windows installation and upgrade, the actual identity provider, hardware, a complete shift, and rollback have all passed. Distribute a trusted, timestamped release through hotel IT before broad deployment. Use Software Updates to monitor installations and request rollback. Mobile background push, biometric app unlock and direct Android USB or Bluetooth drivers are platform-specific. Windows uses the running application's alerts, Windows lock and sign-in, and installed Windows printer queues.

If a check fails, stop new transactions, reconcile pending work and block the affected terminal in QR Admin. Return to the approved staff portal. Preserve the local profile for recovery. Record the version, time and failed step without including passwords, payment references or guest details.

## Receipt printing and recovery

- With the receipt printer left blank in QR Admin, select **Print…** for a Windows queue or **Save PDF…** for a PDF at the configured receipt size. A terminal assigned to Microsoft Print to PDF opens Save PDF directly. Use a unique filename and store guest receipts only in an authorized location.
- For a physical device, match the paper width in QR Admin and the Windows printer driver. Select the appropriate roll or form and check the printer’s printable width. Print a short ticket and a long ticket. Check the header, totals, final line, cut position and readability. A Letter queue will leave unused space beside the narrow receipt.
- If a collection response is lost, select **Check collection**. Wait for the remaining balance to refresh before taking another payment. Compare the server entry with the drawer. Do not collect twice. Check output before reprinting and choose a reason for each copy.
- For an update, reconcile the drawer, verify pending work and close POS in every session. Run the new all-users installer with administrator approval. Sign in, open the terminal panel and verify version and outlet. Keep the prior verified installer with IT for rollback. If necessary, stop trading, reconcile, close the app and reinstall the previous approved build. Keep the encrypted profile intact. A blocked or compromised terminal must stay blocked until cleared by the administrator.

## Optional training

For deliberate sample-only training, press Windows + R and run `"%ProgramFiles%\HotelQR POS\HotelQR POS.exe" --practice`. Confirm the yellow Practice badge before entering test orders. Training has separate storage and cannot place hotel orders. Choose Staff sign-in when ready to leave training.

## RC32 menu checks

1. Open **Guest Ordering → Desktop POS menus** in QR Admin. Set the hotel default, then customise one test outlet. Confirm that saving requires owner verification.
2. Sign in on an approved Windows till and open **Order**. Check that only the selected menu contributes items, search results, categories and favourites. Scan an exact SKU in another enabled menu to switch and add it.
3. Add a meal, a drink and a paid service to the same table. Hold and restore the order, then review quantities, prices and the destination together.
4. Select a complimentary service. Confirm the table or room, enter the request and send. Check the service queue and confirm the order total has stayed the same. Spa requests also need a preferred time.
5. Disable a menu for the test outlet and reopen Order. Check that it is absent. Restore the inherited settings after testing.
