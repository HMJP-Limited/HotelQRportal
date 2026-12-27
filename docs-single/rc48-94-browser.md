# RC48.94 · Portal browser workflows

The RC48.93 main run exposed failures in both QR Admin and Staff workspaces. A shared mock could supply an invalid permission response before the first screen rendered. Several workflows also depended on older role assignments, labels, or the desktop layout at phone widths.

## Portal changes

- Handle missing promotion outlets and invalid reporting data safely. Keep restricted actions unavailable when permission data is incomplete.
- Improve contrast and accessible control names in QR Admin. Show report counts for the current filtered page, with separate indicators for download readiness, work in progress and review.
- Keep phone order actions clear of navigation and preserve access to the guide.
- Update the Standard and Legacy release metadata and QR Admin download checksums together.

## Regression coverage

- Exercise permission-specific routing, payments and printed receipts, catalogue operations, staff navigation, branding, notifications and report controls with the current service contracts.
- Expand the mobile order details before selecting a destination. Check offline replay and each payment method through the mobile bridge.
- Check the email preview sandbox and its rendered content separately from the accessibility scan of the surrounding settings page.
- Wait for the sign-in challenge and guest detail route before asserting the destination state on slower connections.

## Rollout

Stage both signed desktop editions, validate update and rollback in isolation and verify published downloads by checksum. Preserve the current terminal assignments. No database migration is required for these browser fixes.

## Signed packages

The production build includes the existing MCP permissions and Director authenticator changes. Its source tree combines the live baseline `0f78e784` with this release. The installer files use the following SHA-256 checksums.

- HotelQR-POS-RC48.94-Legacy-Update-Windows7-SP1-x64.exe — `337ea5e96475e187991b516375d789ff0d97b10200299f1c83df8e057ce7fc64`
- HotelQR-POS-RC48.94-Legacy-AutoSetup-Windows7-SP1-x64.exe — `4da383947ba7657d1647e87461ae3db35cc44f2a919fa728d4a3b301adc400bf`
- HotelQR-POS-RC48.94-Standard-Windows10-11-x64.exe — `b5e1f21f014e99f788a0b8105986f10c06de694e6c442119d9ec6e4d0964ed13`
