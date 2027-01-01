# HotelQR POS for Windows x64

RC48.369 shows each stock movement with the responsible staff member and time. Items Sold reports show net receipts after corrections, physical count and variance. Shift summaries include breakfast sales for the local date the shift began.

RC48.127 adds Supervisor and Stock Keeper dashboards with scoped duty queues and independent correction controls.

RC48.126 updates staff workspace tables, adds the My shift menu and groups notifications by conversation, outlet, type or day.

RC48.125 adds the Hotel Operations Dashboard, scoped follow-ups, staff support tickets and updated stock, split sales and preparation queues. Existing terminal assignments are preserved.

RC48.124 unifies the five management workspaces, consolidates legacy Manager identities under Hotel Manager and updates split bills, outlet stock and sales reporting.

RC48.123 opens food and drink menus on personal favourites and redesigns God View, Daily Summary and split order printouts.

RC48.122 includes stock movements and reconciled closing balances in Items Sold, Daily Summary sales and outstanding balances by split order origin, and optional hotel-local times for order and sales date ranges.

See the [RC47 breakfast, reporting and category guide](RC47.md).

See the [POS release roadmap](ROADMAP.md) for open and deferred releases, and the [RC46 barcode sales guide](RC46.md). The [RC45 pilot guide](RC45.md) covers reports, orders and SKU setup.

The Windows application provides a dedicated role-based dock, order entry, table checks, cashier controls and an isolated training catalogue. Other workspaces reuse the shared staff portal components. Start and Desktop open staff sign-in. The administrator installer finishes without launching an elevated cashier process. See PILOT.md for migration from RC4. Use the explicit `--practice` argument for no-account training. Its separate user data and bundled sample files keep practice orders out of the hotel.

## Choose the Windows edition

Use Standard on supported Windows x64 computers. Legacy is a temporary compatibility pilot for Windows 7 SP1 x64 with SHA-2 support, .NET Framework 4.8, PowerShell 5.1 and working TLS 1.2. Windows 7 and Electron 22 are out of support. Test Legacy in isolation. Verify the printer, manual lock and the available sign-in options before considering any operational use.

For the first Legacy install use [Legacy Auto Setup](legacy/setup/Install.txt) as administrator. It checks and installs prerequisites and can repair an earlier Standard installation. Complete the interactive repair if prompted. Release approvals and rollback stay within one edition. RC26 Legacy is the first baseline and has no earlier Legacy release to restore.

## Finding help

Choose **Sign-in guide** for account and terminal approval help. After signing in, tap **Guide** at the top, choose **More → Staff guide** or press **F1**. Search by task or use the topic list. The instructions are bundled with the POS and follow the workspaces available to the signed-in operator. Close the guide with **Esc** or the close button to resume work with the same basket.

## Operating the till

The app measures the available space automatically. Check **POS terminal → Automatic layout** for the usable size. On a 1024 × 768 till with 100% scaling, expect 16 photo tiles with a 320-pixel ticket. The same layout fits a 1024 × 697 window. At higher scaling, Windows gives applications a smaller working area. The layout may show fewer tiles. Use full screen to recover space. On very small displays use the Cash till, POS & transfer and Print receipt tabs.

| Action                           | Touch control                     | Keyboard |
| -------------------------------- | --------------------------------- | -------- |
| Open the staff guide             | Guide                             | F1       |
| Search the catalogue             | Find an item                      | F2       |
| Open order entry                 | Order                             | F3       |
| Open table checks                | Tables                            | F4       |
| Take payments                    | Till                              | F6       |
| Find orders you placed           | My orders                         | F7       |
| Review the basket                | Review order                      | F8       |
| Check guest orders               | Incoming orders                   | F9       |
| Find another permitted page      | More                              | F10      |
| Toggle full screen or exit kiosk | POS terminal → Toggle full screen | F11      |

- Choose the correct outlet and destination. Use the list or photo icon to switch display modes. The heart marks a favourite. Use the pencil for kitchen notes. Hold saves a draft. Use Saved to resume it with an empty ticket.
- In Tables, select a table to see its rounds and balance. Confirm the full order number and destination before settling a bill.
- For cash, confirm the applicable amount. Exact cash fills the tender field with that amount. Keypad lets you enter a different tender. Check change before choosing Record collection. Neither helper submits payment on its own.
- The lock icon ends access at the till. Each staff member signs in individually. Permissions determine which shortcuts and outlets appear. The app’s kiosk setting controls presentation. Use Windows policies for workstation lockdown.

## Computer registration

The elevated installer creates a random 32-byte identifier on first install, stored under HKLM in the 64-bit registry view with Windows machine DPAPI protection. Upgrades reuse the identifier. The main process gets it via a private child process pipe and seeds only the existing device cookie before opening sign-in. Failure to load it stops startup. The API enforces approval per property and staff role restrictions. No shared login or database migration is needed.

[Windows machine DPAPI](https://learn.microsoft.com/en-us/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) allows local users to decrypt the registration. Treat local Windows accounts as trusted to use the device. This is a bearer registration, without hardware attestation. User credentials, journal keys, tokens and financial records never enter the machine registration. The 80 mm isolated QA run substitutes a test registration for the Windows helper, launches a separate profile with a waiter, and checks session revocation for both profiles.

## Server rollout

1. Back up the target database. Apply the additive Prisma migration 20261216130000_desktop before deploying the matching API and QR Admin. Existing mobile devices have a null terminal policy.
2. On the regular shortcut, the first staff login registers a pending Windows installation. The regular app uses the production staff hostname. The API requires a configured, approved device. The client also checks for a successful policy response before opening a staff workspace. A previous server cannot activate the till.
3. In QR Admin → POS Terminals, match the displayed device identifier, choose the name, outlet, initial workspace and optional Windows queue. Select Pilot and stable for an RC build. Stable only requires a numeric release version. A kitchen station pins the display filter without granting any new permissions. Leave queued cash off for the first pilot. Approval and changes require an owner and MFA. Blocking or reconfiguring ends current sessions. A restricted terminal rejects users with other assignments, including property-wide roles. The identifier matches a registration request. It is not a one-time secret.
4. Sign in again. The terminal panel lists installed queues and recent print submissions. Configure prep routing and drawers in the outlet equipment screen. A Windows print submission only confirms the spooler accepted the document. Check output before reprinting. Local history retains the last 50 submissions per operator. Confirm uncertain jobs only after inspecting output. The app reports the count needing review for that operator on sign-in and every minute while active. The database is the financial source of truth.
5. Keep open shifts, uncertain collections and unsent orders under operator control. Reconcile before rollback. Stop using the desktop shortcut, block the terminal and resume with the previous staff web workflow. Do not delete the local profile or migrate it to another Windows account with unresolved work. The uninstaller preserves profile data.

## Rebuild and verify

Use the repository's Node and pnpm versions. Install the workspace with the frozen lockfile and build shared packages and the API first. On Linux, supply Python 3, NSIS 3 with MUI2, curl and MinGW-w64 x64 (set MINGW_CC to override x86_64-w64-mingw32-gcc-posix). From apps/desktop run `OUT_DIR=release/standard bash build.sh` and `HQR_LEGACY=1 OUT_DIR=release/legacy bash build.sh`. Keep one installer per release directory. Legacy pins Electron 22 and packages the compatibility dependencies from legacy/package-lock.json. POS_CACHE overrides the download cache. OUT_DIR overrides release/. The Windows runtime is SHA-256 pinned. The package step installs build tools into a temporary directory, builds the renderer, embeds the archive digest and creates the all-users installer. For a signed build install osslsigncode and set HQR_SIGN_DIR to a protected absolute directory containing sign.crt, an encrypted sign.key and a private passfile. The build signs and verifies the device helper, application, uninstaller and installer. Omit the variable only for unsigned development packages. Never package the private key or passfile.

RC21 uses a private code-signing authority and RFC 3161 timestamps. Read the [release and update instructions](updates/README.md) before building or distributing signed versions.

For the desktop tests set POS_TEST_DIR to an empty test directory with the matching Linux Electron runtime in linux/. Stage the current renderer using `bash stage.sh "$POS_TEST_DIR/app"` after building. Use a disposable Linux session with an X display of at least 1366 × 768. Run `node --test vault.test.cjs access.test.cjs installer.test.cjs`, `node practice.test.cjs` and `node smoke.cjs`. Set ASAR to the extracted resources/app.asar for the latter two tests. The smoke case loads the public sign-in presentation, then replaces API responses with fixtures before form submission. The Practice test also checks the API block.

The database case qa.cjs is restricted to a disposable database named hqrpos on 127.0.0.1 port 55637 with a separate local API on port 55639. Use a separate Valkey. Apply migrations and the API performance fixture. Run `node seed-qa.cjs` once after building the API. Supply a test-only loopback HTTPS certificate qa.pem, its private key qa.key and the base64 SHA-256 digest of its public key in spki under POS_TEST_DIR. The harness changes the host in an isolated staging copy, opens port 55640 on loopback and simulates print acceptance. Run once for each POS_ROLL value 58, 76 and 80. The tests create sample owners, approvals, orders and collections. Destroy the disposable database afterwards. Never run these fixtures against a shared service.

## Remaining release gates

- Validate on the actual Windows computers, including install/uninstall, protected storage, single-instance lock, display scale, login methods, sounds, keyboard and touch, sleep, scanner, printers, drawer, power failure and network loss. Test each assigned role and close and reconcile whole shifts before rollout.
- Establish trusted distribution and test upgrades and rollback outside active shifts. The build policy controls which versions can connect. Install once as an administrator. The service applies approved releases after the POS closes and safety checks pass.
- Offline cash queueing is experimental. Use draft-only mode until conflict, stock, price and closed-shift recovery tests pass. No offline card, transfer verification, PMS posting or shared local kitchen service. Manual POS confirmation still requires a separately approved bank terminal slip.
- Exercise external sign-in, provider redirects, room charges, financial recovery and kitchen routing on staging. Passkey and SSO sign-in use a one-time browser handoff. Test the Windows protocol association with the intended browser. Existing staff workspaces outside the till use their compact portal layouts.

### RC3 print checks

The print window validates the receipt in its sandbox. Thermal pages keep their roll width and gain 3 mm top clearance. PDF export preserves vector text. The print test forces Letter paper through Chromium in addition to checking direct PDF sizes and marked reprints. Use the Windows driver for final hardware checks. Run the desktop database test on a fresh isolated fixture for each suite. It interrupts one successful cash collection response and verifies the retry, remaining balance, closing count and manual payment confirmations.

For a timestamped package set HQR_TIMESTAMP_URL to the approved HTTPS RFC 3161 service before running build.sh with signing enabled. Record the installer digest and verify the full certificate chain and timestamp on the target Windows image before stable release.

### Stock Taking Worksheet II in RC48.115

Open **My Orders → Print stock worksheet**, select the bar and choose **II — Opening count and stock added**. Use **Opening** for the units on hand when yesterday began. Record only additional units received that day in **Added**. Enter zero when none were received. Worksheet I remains the default for sales and physical counts. Both worksheets use the Stock Count template and the selected outlet’s worksheet print rules. Printing or saving a PDF leaves inventory unchanged.

### Compact worksheets in RC48.114

The worksheet follows the summary heading with an Internal badge, outlet, sales date and print time. The Stock Count template controls paper, logo, contact, staff name, text size, spacing, footer and default copies. Outlet print rules can override the printer and copies. The A4 download has one copy. Product codes sit alongside the name when space allows on sheets and directly below it on rolls.

### Stock taking and shift activity in RC48.113

Open **My Orders → Print stock worksheet** and select the supplying bar. The worksheet uses yesterday’s calendar date in the hotel’s time zone. Enter units sold in **Sold** and the physical balance in **Count**. Record zero explicitly and leave unresolved entries blank for review. Inactive products remain listed so leftover stock can be counted. Printing a worksheet never posts a stock adjustment.

**Summary → Items sold** shows each recorded product’s opening and closing quantities for the report window. Balances include everyone’s movements at the outlet, even when the sales filter covers just one person. An open period shows the balance so far. A dash or N/A means that a balance is unavailable. Previously sealed reports retain their original data.

**Operations overview** opens on **My shift** using the same outlet windows as My Orders. An overnight shift includes activity after midnight. Use Daily, Weekly, Monthly or Yearly for calendar periods.

### Outlet print rules in RC48.112

In QR Admin, a Super Admin can open **Print & Document Management → Outlet Print Rules**. Choose the outlet, document and event. Select **Do not print**, one to three copies or **Use hotel default** to remove an override. Save and complete identity verification. Changes are audited. Reload before editing if another administrator saved first.

- Configure manual prints, supported automatic events and reprints separately. Automatic preparation still requires an eligible station route. Automatic merged payment receipts require an explicit rule. A printing failure never calls for collecting payment again.
- On Windows, enter the exact queue name installed on the affected terminals or leave the field empty for the terminal default. A missing named printer stops the job. Kitchen and bar gateways use their own configured printer IDs. Browser and mobile print dialogs select their own printers.
- Merged checks and receipts use the combined bill template. The daily breakfast report uses the summary template and the configured rooms outlet. Each copy includes both sections in order. Long lists continue onto additional pages.
- Verify routing with the intended outlet, terminal and paper size. Offline printing uses the last synced templates and rules. Let terminals reconnect after settings change.

### Check for updates

Open POS terminal → Check for updates. QR Admin assigns releases. Leave POS open while the Windows service stages both signed packages. Finish print reviews, sync work and close tills. During the approved window, choose Close POS and install and confirm. Close all other POS sessions, then reopen after installation and check the version. An interactive RC24 or RC25 installation upgrades the service for immediate checks. Older service versions stage on their existing polling interval.

RC25 keeps the update dialog polling while other POS widgets refresh. Leave the dialog open after checking. Once Windows verifies the assigned release and rollback package, the install action appears automatically.

### Windows updater repair

From RC35, open **POS terminal → Repair updater** or choose **HotelQR Updater Repair** from Windows Start. Both paths use the signed copy installed on this PC. Follow the [repair and diagnostics instructions](updates/README.md) before changing the Windows service.

## RC48.116

Cashiers start a shift before trading and can request an extension when it ends. Scan a guest check or sales receipt in Till to review the order before taking payment. QR Admin controls barcode and QR printing. Food and drink favourites rank separately. Items Sold and breakfast worksheets use the compact layouts.

## RC48.121

My Last Shift uses recorded shift boundaries for summaries, printouts and exports, including overnight shifts.

## RC48.120

My Orders includes My Last Shift for the latest completed shift. Food and drinks each show up to 24 automatic favourites ranked by units sold, followed by other manually saved favourites.

Staff Shifts supports End Shift Now with a verified review and a closing summary. All Orders supports separately granted reversal requests and decisions for manual POS and transfer recording errors. An independent reviewer must verify the evidence and any duplicate link. No bank refund is issued.

## RC48.119

In All Orders, select one or more orders and choose Move to Shift. Select the staff member and shift, enter the correction reason and review before confirming. Super Admin can grant orders.move_shift per outlet. Sales and tracked stock follow the selected shift. Receipts and payment collectors retain their original timestamps and identity.

## RC48.118

Approved Windows tills can verify the device before shift check-in. Cashiers see shift times, extension decisions and the next available action. Orders and payments still require an active shift.

For transaction printing, select the staff profile, choose **Master PIN · Print transactions**, select your own saved Super Admin profile and complete PIN and authenticator verification. This opens a full administrator session filtered to the selected staff member. Sign out after printing. Use **My PIN & profile** after full sign-in to enrol on each approved PC.

Staff with breakfast reporting access can print the selected service date through the Rooms print rules, including past dates outside breakfast hours.

## RC48.117

Items Sold shows ADDED alongside ST-B4. ST-A is expected stock after regular and executive sales. Earlier sealed reports retain their original balances.
