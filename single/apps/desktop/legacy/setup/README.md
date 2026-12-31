# RC48.367 Legacy prerequisite bootstrap

RC48.367 shows each stock movement with the responsible staff member and time. Items Sold reports show net receipts after corrections, physical count and variance. Shift summaries include breakfast sales for the local date the shift began.

RC48.127 adds Supervisor and Stock Keeper dashboards with scoped duty queues and independent correction controls.

RC48.126 updates staff workspace tables, adds the My shift menu and groups notifications by conversation, outlet, type or day.

RC48.125 adds the Hotel Operations Dashboard, scoped follow-ups, staff support tickets and updated stock, split sales and preparation queues. Existing terminal assignments are preserved.

RC48.124 unifies the five management workspaces, consolidates legacy Manager identities under Hotel Manager and updates split bills, outlet stock and sales reporting.

RC48.123 opens food and drink menus on personal favourites and redesigns God View, Daily Summary and split order printouts.

RC48.122 includes stock movements and reconciled closing balances in Items Sold, Daily Summary sales and outstanding balances by split order origin, and optional hotel-local times for order and sales date ranges.

Internal Windows 7 SP1 x64 pilot. See [the installation checklist](Install.txt).
Distribute the single signed setup EXE separately from the service's much
smaller Legacy installer. Never feed this interactive bootstrap to the updater.

## Rebuilding

Use the desktop release signing environment with HQR_SIGN_DIR and HQR_TIMESTAMP_URL.
Set NET35_REFS to the .NET Framework v3.5 reference assemblies, PAYLOAD to a
protected directory of release inputs and OUT_DIR to the build output.
Run bash build.sh with Mono mcs, Node and the x86_64-w64-mingw32 resource compiler.
The bootstrap targets CLR 2 and has no prior PowerShell or .NET 4 dependency.

Verify source signatures and hashes independently before changing payload.sha256.
The SHA-256 list pins the inputs. Use only public DER certificates from the
approved hotel release and named Microsoft, ISRG and USERTrust roots. Legacy.exe
is the signed RC48.367 Legacy all-users NSIS installer. Setup.cs additionally pins
the installed application and updater. Update all version and hash checks and
the resume path together for a new release. Preserve the existing release.
Use 7-Zip (or set SEVEN_ZIP to its executable) to check all four installed
file pins against Legacy.exe at build time. Extract Sectigo-R41.crt and the
cross-signed Sectigo-R46.crt in DER format from the verified RC27 Legacy
timestamp chain. Verify the timestamp signing certificate through these two
intermediates against the pinned USERTrust RSA root. Setup installs them in
the machine intermediate store so service checks can build the chain locally.
Do not place signing keys in PAYLOAD.

## Regression checks

Compile Plan.cs and PlanTests.cs together with mcs and run the test executable.
On a build host use the signed EXE with /verify to check embedded bytes without
invoking installation. Check Authenticode independently. Test an altered copy
for a failing return code. Pilot on an isolated clean SP1 x64 PC, a prepared PC
and a PC with an earlier Standard install. Exercise deferring a restart, admin
logon continuation, running setup twice, service startup and the printer.
A passing plan test cannot certify Windows servicing or physical peripherals.

## Release inputs

Rename the three Microsoft Update Catalog packages to their KB numbers with
the .msu extension. Extract Win7AndW2K8R2-KB3191566-x64.msu from the WMF ZIP as
3191566.msu. Rename the .NET installer to net48.exe and Microsoft root to ms2011.crt.

- https://catalog.s.download.windowsupdate.com/c/msdownload/update/software/updt/2017/05/windows6.1-kb4019990-x64_35cc310e81ef23439ba0ec1f11d7b71dd34adfe5.msu
- https://catalog.s.download.windowsupdate.com/c/msdownload/update/software/secu/2019/09/windows6.1-kb4474419-v3-x64_b5614c6cea5cb4e198717789633dca16308ef79c.msu
- https://catalog.s.download.windowsupdate.com/c/msdownload/update/software/secu/2019/03/windows6.1-kb4490628-x64_d3de52d6987f7c8bdc2c015dca69eac96047c76e.msu
- https://download.microsoft.com/download/f/3/a/f3a6af84-da23-40a5-8d1c-49cc10c8e76f/NDP48-x86-x64-AllOS-ENU.exe
- https://download.microsoft.com/download/6/f/5/6f5ff66c-6775-42b0-86c4-47d41f2da187/Win7AndW2K8R2-KB3191566-x64.zip
- https://www.microsoft.com/pki/certs/MicRooCerAut2011_2011_03_22.crt

## RC48.116

Cashiers start a shift before trading and can request an extension when it ends. Scan a guest check or sales receipt in Till to review the order before taking payment. QR Admin controls barcode and QR printing. Food and drink favourites rank separately. Items Sold and breakfast worksheets use the compact layouts.

## RC48.121

My Last Shift uses recorded shift boundaries for summaries, printouts and exports, including overnight shifts.

## RC48.120

Staff Shifts supports End Shift Now with a verified review and a closing summary. All Orders supports separately granted reversal requests and decisions for manual POS and transfer recording errors. An independent reviewer must verify the evidence and any duplicate link. No bank refund is issued.

## RC48.119

In All Orders, select one or more orders and choose Move to Shift. Select the staff member and shift, enter the correction reason and review before confirming. Super Admin can grant orders.move_shift per outlet. Sales and tracked stock follow the selected shift. Receipts and payment collectors retain their original timestamps and identity.

## RC48.118

Approved Windows tills can verify the device before shift check-in. Cashiers see shift times, extension decisions and the next available action. Orders and payments still require an active shift.

For transaction printing, select the staff profile, choose **Master PIN · Print transactions**, select your own saved Super Admin profile and complete PIN and authenticator verification. This opens a full administrator session filtered to the selected staff member. Sign out after printing. Use **My PIN & profile** after full sign-in to enrol on each approved PC.

Staff with breakfast reporting access can print the selected service date through the Rooms print rules, including past dates outside breakfast hours.

## RC48.117

Items Sold shows ADDED alongside ST-B4. ST-A is expected stock after regular and executive sales. Earlier sealed reports retain their original balances.
