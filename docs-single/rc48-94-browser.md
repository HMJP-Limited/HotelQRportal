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
