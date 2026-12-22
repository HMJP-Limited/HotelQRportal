# Hotel SKU 1.4.0

Hotel SKU is a native Android 11+ companion for editing products, photographing items, publishing listings, linking barcodes and managing prices. The staff website, HotelQR Staff 2.8.1 and HotelQR POS RC45 can use the approved links when taking an order. A barcode is a separate identifier. Linking one leaves the internal SKU, product, outlet assignments, prices, stock and service rules intact.

## Manage installations in QR Admin

Open **Software & Devices → Hotel SKU** (`/software/hotel-sku`) as the hotel owner. Confirm the selected property. Download the APK or scan the installation QR code on the phone. Check the version and SHA-256 file before installing. Before an in-place update, sync queued scans and keep the existing app installed.

- **Follow hotel policy** is the default. If the hotel requires mobile approval, pending phones cannot sign in.
- **Approved devices only** adds an approval requirement specifically for Hotel SKU. Match the short code displayed at sign-in to the phone in **Hotel SKU devices**, approve it and sign in again.
- **Disable Hotel SKU** ends app sessions and prevents app sign-ins for this property. Re-enable access by selecting either of the other policies. This leaves catalogue configuration and existing barcode sales in place.
- **Sign out** ends a single session. **Block** ends the phone’s sessions and prevents further sign-in on that installation. Blocking does not wipe offline data. Use **Unblock and approve** only after confirming the device is trusted.
- Access changes require identity verification. **Recent app activity** lists the last 20 changes and the staff member who made each change. The displayed app version is the most recently reported version.

## Launch at a property

1. In the staff portal, open **Product Catalogue → SKU & Barcodes** (`/management/catalogue/sku`). The page lists only properties for which you hold barcode access. Choose the correct property before working with products. Owners and property administrators can open **Settings** to review registrations, staff grants, offline capture, feedback and labels. Saving settings requires identity verification. The **All Products** shortcut opens the same workspace for the current property.
2. Download the app from **Software & Devices → Hotel SKU** or the staff profile. Install on an approved Android device, sign in with the hotel account and complete MFA when required. Allow camera access or enter codes manually. Device approval rules still apply.
3. Choose **Link a barcode** and match the product name, internal SKU, packaging and physical size. Scan the whole barcode and verify the unit before submission. Use **Products** to add another code to an existing item. Check **Approvals** for any pending links. A second manager is required for delegated submissions. Replacing a conflicting live assignment needs a reason and another authorized administrator.
4. Scan each distinct size separately. For Malta Guinness choose the matching bottle size. Link the Olmeca 70 cl bottle to TDH-RED-094 and keep the shot TDH-RED-081 separate. Only set a second selling unit if staff should explicitly choose between two existing listings. A six-pack of the same single item can add six units. A separately priced pack needs its own existing listing. Units are whole numbers. No bottle-to-shot fractional conversion is inferred.
5. Refresh the outlet menu on every till. Select the actual destination, then use a keyboard scanner with an Enter suffix or type the code in product search and press Enter. In HotelQR Staff use **Scan SKU**. Continuous camera mode suppresses repeated frames. Use **Allow same SKU again** for a second identical bottle. Verify the outlet price, quantity, applicable charges, bill and receipt before general rollout.

## Sign-in and navigation

Enter your work email and password on the first screen. When the server requests two-factor verification, use your authenticator or an unused recovery code within two minutes. Tap **Use a different account** to start over.

On a personal phone with strong biometrics enrolled, choose **Account → Enable biometric sign-in** and confirm with Android. The app protects the rotating session token with Android Keystore. It does not save your password or code. Use **Lock now** or leave the app, then tap **Sign in with biometrics** to reopen your active session. Hotel session limits and device access policies still apply. Sign in again after expiry or revocation. To remove the saved session, disable the feature in Account or sign out. Keep it off on shared phones.

Use **Home**, **Products**, **Queue** and **Account** to navigate. The centre scan button opens the actions allowed for your account. For camera troubleshooting open **Account → Device & scanner test**.

## Products and pricing

Open **Products** and choose a **Group / menu**. Search by name, SKU, size or linked barcode. Tap the barcode icon beside search to look up an active code across menus without assigning it. To link a new barcode, open the product first and choose **Scan**. After linking or going back, the app restores the menu, search, filters, layout and list position.

Use **With codes** to see products with an active link or **Without codes** to see active products without one. Tap the selected filter again to clear it. Choose **Hidden** to manage unpublished products. Switch between grid and list at any time. Each staff account has its own view preference per hotel on this phone. Both layouts and **Recent assignments** show the product photo when available.

A property-wide hotel owner or property administrator can make the following changes while online. Barcode registration and inventory grants alone do not permit these changes.

- **New product** creates a catalogue record. Choose the group, category, preparation station, internal SKU, name, optional brand and size, pricing and either one active outlet or all active outlets. Leave **Publish for sale now** off to save the item hidden. Review the details and confirm, then link its barcode. You can finish a draft from its product details on this phone.
- **Edit product** updates the English name and description, category, brand, pack size, alcohol flag and default preparation station. Other languages, the menu group, internal SKU, barcodes, existing outlet settings and stock are preserved.
- **Product photos** accepts a new camera photo or a single image from the system picker. Review and save each photo. The app rotates and resizes still images locally and re-encodes them without EXIF data. The first image is the cover. Choose **Make cover**, **Replace** or **Remove** to manage up to five images. Camera permission is separate from gallery selection. A biometric lock can require verification on return.
- **Products → Hidden → select a product → Publish product** shows existing listings or asks for a price and outlets for a managed draft without listings. Confirm to make it active. Paused outlets, schedules and stock limits still apply. **Hide product** takes the product off sale everywhere and retains its settings. Open **Product Studio** on the product for review and changes to existing assignments.
- **Products → product → Manage prices** edits cost, default selling price and custom outlet prices together. Uncheck **Custom price** to restore inheritance at an outlet. Prices use the displayed currency and up to two decimal places. Pausing an outlet, changing its stock mode and assigning products are separate operations.
- **Bulk pricing** starts with the current search and menu filters. Choose the hotel default or one outlet, select the products, and review the old and new amounts before saving. An outlet can take a new fixed amount or return to each product’s default. Only assigned outlets in the hotel currency are eligible for bulk outlet edits. Work in batches of up to 100 products and 1,000 outlet entries.
- A stale price or outlet revision rejects the entire batch. Reload the catalogue, check the latest amounts and make a fresh selection. After a network interruption, reload before retrying. The automatic retry queue is for barcode links. Product drafts require a separate review.

## Mobile Product Studio

Property-wide administrators can open **Products → select a product → Product Studio**. The API checks the signed-in hotel and role on every request. Giving someone the barcode registrar or inventory grant does not give them editing rights.

- **SKU & review** changes the internal reference and review note. Hide the product before flagging it for review. Review it and clear the flag before publishing. A different menu prefix cannot move the product to another menu.
- **Outlets & service** controls assignment, pausing, price inheritance, preparation station, service periods, stock source, featured status and display order. Unassigning preserves saved prices and balances. Switch the stock source only after checking the selected balance.
- **Inventory** supports an opening receipt, signed adjustments, returns, stock tracking and units. Counts, transfers and pack receipts remain available for tracked stock. The app shows reservations and movement history.
- **Dietary & allergens**, **Modifiers** and **Translations** use hotel settings and shared validation. Add options with price differences and allergen tags. Save a pending translation or approve a new version. **Change history** shows current and previous values recorded by the API.
- **Filter & sort** includes categories, assigned outlets, missing images and costs, review status, tracking, sorting and page size. **More actions** applies reviewed bulk changes to eligible products at one outlet. Bulk pricing remains separate.
- **Print & PDF** can send a summary, detailed sheets or a Code 128 label to Android Print, or save directly in Downloads. Detailed sheets contain costs. Use a trusted device, verify paper dimensions, and remove sensitive exports when done. Labels require the hotel label setting and an active barcode.
- When a connection drops after login, keep a local draft of a catalogue change if hotel policy allows it. Photos require an online upload. Open **Queue → Product drafts** and check the server version before submitting. For a conflict, open the current record, verify whether the earlier change arrived, reapply only missing edits, then discard the old draft. Local drafts are per account and property. There is no offline sign-in.

### Photography

Under **QR Admin → Software & Devices → Hotel SKU → Camera presets**, the owner can set minimum top, bottom, left and right margins, background and shadow per product group. Verify with MFA to save, then refresh the mobile catalogue. This is an app setting. Product management stays in staff tools.

After capture or gallery selection, choose **Remove background & frame**. The bundled U²-Net small model runs on the phone via ONNX Runtime. The app scales and positions the subject without stretching it. Compare the original with the cutout, especially bottle necks, transparent glass and reflective packaging. Keep the original or retake if edges are missing. Only the image approved with **Save photo** is sent to the hotel API. The source URL is optional. Use **Order, image fit & alt text** for existing photos.

## Operating rules

- Active links are unique per property after normalization. Existing internal SKU search remains available. Unrecognized codes never create products. A stock-only code stays out of sales. Review recent unknown scans, changes and verifications in **Activity**. Download CSV for a record of the latest 1,000 events.
- Property administrators and group administrators can manage access and tracked stock. Property managers can link and review. Delegating registrar or inventory rights grants property-wide product and price visibility. Inventory rights allow tracked stock operations. These grants do not assign sales outlets. The sales menu only receives links for eligible products in the selected outlet.
- **Import** accepts the downloaded CSV layout or the first worksheet of an XLSX. Keep codes as text, including leading zeros. The Ternopil Dew product checklist uses columns A, F and G for the existing SKU, verified size and barcode. Leave unverified barcodes blank. Review the preview before submitting up to 250 links at once.
- **Labels** produces Code 128 files in SVG, PNG, JPEG, single-label PDF and A4 PDF. Select an available outlet when including prices. Print at actual size, check the quiet zones and scan a sample. Label output is independent of receipts, QR cards and ID cards.
- Start online to authenticate and load the catalogue. When enabled, disconnected submissions are saved in private app storage by user and property. Keep Home or Queue open while connected for automatic retries, or choose **Sync next capture**. After an app restart, sign in again. Resolve declined entries before clearing the device or uninstalling. Inventory changes require a connection. Confirm each stock movement and refresh after a conflict.
- Pause barcode sales in Settings or retire a link in Assignments. Refresh tills. The server validates scanned links on order review and placement. A retired or changed link on an unsent order requires review. Replaying a completed request returns the prior order. Existing sales history stays intact.

## Build and verification

Hotel SKU 1.4.0 uses the existing 20261221160000_hotel_sku schema. Camera presets live under separate keys in sku_options. No data backfill or new migration is required for a 1.3 upgrade. Release the matching API, both web bundles, versioned APK and checksum. Keep old installers available during the upgrade.

Run bash build.sh from this directory with Android build tools, Java, Python 3 and curl on PATH. Set ANDROID_JAR to android.jar, R8 to the R8 jar, SKU_KEY to a protected keystore and SKU_PASS_FILE to its password file. RES_JAR optionally selects the Android resource jar for aapt2. Use the same signing identity for in-place updates. The build checks the digests for ZXing, the U²-Net model, ONNX Runtime Android and its notices, verifies the signed APK and writes its SHA-256 file in build/.

The Robolectric suite uses API 35, JUnit 4 and an isolated API fixture on loopback port 56279. Supply HV_QA_USER as JSON with email, password and a fresh code for a synthetic user. Include ONNX Runtime for the host JVM (1.23.2) on the test classpath. Point SKU_MODEL at the bundled build/u2netp.onnx and SKU_TEST_PHOTO at a centred bottle fixture with a clear background. The suite mutates a test catalogue. Never route this fixture to a real hotel. Run the contracts, API, staff portal, QR Admin and staff-native suites and the desktop unit tests. For hardware acceptance use a phone, actual bottles, USB scanner and intended label and receipt printers at a training outlet.
