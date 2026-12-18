# HotelQR POS 1.0.0-rc.5 · Windows x64 test guide

**HotelQR POS opens staff sign-in.** After authentication, orders and payments are live. Use an authorized pilot outlet for transactions. Cashier testing requires an approved terminal and the cashier role.

## Install once per POS computer

The installer requires a Windows administrator. Daily operators use standard Windows accounts. Registration is shared across this computer's Windows profiles for the same hotel. Every operator must sign in to HotelQR individually. Keep the Windows machine under hotel control.

1. Reconcile held and queued orders, print jobs and the drawer. Sign out and close POS in every Windows session. For an RC4 migration, uninstall old per-user copies from their original Windows accounts and unpin old shortcuts. Preserve their encrypted profiles for recovery. Local drafts and pending work are not migrated. Retire the corresponding old terminal approvals in QR Admin.
2. Compare the downloaded installer with the release SHA-256. The internal signing certificate is self-signed. Its SHA-256 fingerprint is 80E233B8698EC73F51C18EED9A9115BE42C4B5231AF27DC4E7D7D3722ECBBA31. Have hotel IT confirm the publisher and signature under its software policy. Stop if Windows blocks installation or the signature or digest differs. Keep security controls enabled.
3. Run **HotelQR-POS-1.0.0-rc.5-AllUsers-x64.exe** with administrator approval. Choose Finish. The installer does not launch a cashier session as administrator. On each profile use **HotelQR POS** from Start or the desktop. The common executable is `C:\Program Files\HotelQR POS\HotelQR POS.exe`.
4. Sign in with an authorized staff account. Match the new computer code in [QR Admin → POS Terminals](https://qr-admin.ternopildew.ltd.ng/access/terminals), directly below Staff Management. Choose the correct property, terminal name, outlet and **Pilot and stable**. Use **Automatic** for mixed roles. Confirm with owner MFA. This is a new registration even if RC4 was already approved.
5. Sign in again. Reconcile and sign out before changing operators. If the till is outlet-restricted, every assignment on the staff account must match that outlet. Keep offline cash queueing off during the pilot.

## Verify shared approval before use

- In a second standard Windows profile, launch the same Program Files app. It should request fresh staff credentials. Use another authorized staff account for the same property and outlet. Verify access with the original approval, the correct role-specific workspace, no other operator's history and no duplicate terminal in QR Admin.
- If a different code appears, check the executable path, Windows profile shortcuts and selected property. Stop and investigate before approving a second device. Install any printer queue under the same name for all operators.
- On a test property, block the terminal and confirm every active profile loses access. Verify a different computer requires its own approval. Never clone an already registered installation into a deployment image.
- For future in-place updates, close the app in every session and run the new all-users installer directly. Uninstalling removes the computer registration. Reinstallation or reimaging requires fresh approval. Revoke the old registration before disposal.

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

Keep this build in the pilot channel until Windows installation and upgrade, the actual identity provider, hardware, a complete shift, and rollback have all passed. Distribute a trusted, timestamped release through hotel IT before broad deployment. Updates are manual. Mobile background push, biometric app unlock and direct Android USB or Bluetooth drivers are platform-specific. Windows uses the running application's alerts, Windows lock and sign-in, and installed Windows printer queues.

If a check fails, stop new transactions, reconcile pending work and block the affected terminal in QR Admin. Return to the approved staff portal. Preserve the local profile for recovery. Record the version, time and failed step without including passwords, payment references or guest details.

## Receipt printing and recovery

- With the receipt printer left blank in QR Admin, select **Print…** for a Windows queue or **Save PDF…** for a PDF at the configured receipt size. A terminal assigned to Microsoft Print to PDF opens Save PDF directly. Use a unique filename and store guest receipts only in an authorized location.
- For a physical device, match the paper width in QR Admin and the Windows printer driver. Select the appropriate roll or form and check the printer’s printable width. Print a short ticket and a long ticket. Check the header, totals, final line, cut position and readability. A Letter queue will leave unused space beside the narrow receipt.
- If a collection response is lost, select **Check collection**. Wait for the remaining balance to refresh before taking another payment. Compare the server entry with the drawer. Do not collect twice. Check output before reprinting and choose a reason for each copy.
- For an update, reconcile the drawer, verify pending work and close POS in every session. Run the new all-users installer with administrator approval. Sign in, open the terminal panel and verify version and outlet. Keep the prior verified installer with IT for rollback. If necessary, stop trading, reconcile, close the app and reinstall the previous approved build. Keep the encrypted profile intact. A blocked or compromised terminal must stay blocked until cleared by the administrator.

## Optional training

For deliberate sample-only training, press Windows + R and run `"%ProgramFiles%\HotelQR POS\HotelQR POS.exe" --practice`. Confirm the yellow Practice badge before entering test orders. Training has separate storage and cannot place hotel orders. Choose Staff sign-in when ready to leave training.
