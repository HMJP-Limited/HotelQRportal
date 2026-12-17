# HotelQR Native Pilot 8

Android pilot 1.0.4 (5) uses the Pilot 7 application ID and pilot certificate. Install over the previous pilot. Distribution outside the pilot requires a managed release signing plan.

## Start a shift

1. Use **Practice without signing in** to rehearse an order and payment without touching a real till. Open **Staff guide** after sign-in for instructions for your role.
2. Check the outlet in the header. In **Print centre → Printers**, configure the receipt or station destination and print a test ticket. Use the same width as the hotel's active document. The XP-80 option uses a 576-dot raster and a short pre-feed. Keep confirmation on until paper handling is verified.
3. In **Print centre → Document**, enter a bill or receipt number. Choose the document and paper, preview the result, then print or share. Large sheets use Android system printing. Kitchen and bar tickets use separate printer routes.
4. Check the physical paper after an interruption. **History** retains the last 50 document jobs for the current operator and outlet on this installation. A successful send or an open system dialog does not confirm physical delivery. Use **Prepare marked copy** and choose a reason for a repeat. Choose **Mark as reprint** for copies previously issued on another device.
5. For a lost payment response, check the collection from the recovery queue before retrying the original request. Never take the money a second time. Reconcile ambiguous bank or terminal results with a supervisor.
6. In **Daily summary**, choose the permitted scope and date or shift. Review the interim X or final Z totals, then print or export PDF or Excel. Summary rendering imports the Desktop RC15 implementation from the staff workspace.

## Deployment and acceptance

Deploy the matching API before distributing the APK. It supplies document metadata, scoped station access, report data and read-only collection verification. No additional database migration is needed on an up-to-date Desktop RC15 installation. Earlier installations must first apply the included server migrations in order.

Run the native type check and Vitest suite from this directory. In the API, run the assisted scope, receipt access, receipt PDF, document examples, receipt printing and POS summary suites. Check combinations of roles at different outlets. Use a separate test property for payment and printing checks.

The pilot test uses an Android emulator and an ESC/POS TCP receiver. Before general rollout, test a real phone with each printer, paper size, cutter, USB or Bluetooth connection, drawer and terminal in service. Include cover open, paper out, interruption, cancellation and reprint. Do not treat successful socket submission as proof that a printer cut paper.
