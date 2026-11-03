# Ternopil Dew print logos

Verified against the official hotel website on 3 November 2026. The website publishes
outlined SVG wordmarks, which supply real vector detail independently of the 96 px favicon.

| Asset              | Pixels      | Use                                  |
| ------------------ | ----------- | ------------------------------------ |
| `primary-logo.png` | 3000 × 1026 | Colour wordmark for light QR designs |
| `light-logo.png`   | 3000 × 1026 | Light wordmark for dark QR designs   |
| `seal-icon.png`    | 1024 × 1024 | Square brand icon / favicon          |

All PNGs preserve transparency. The wordmarks are rasterized directly from the official
SVG masters with their aspect ratio intact. The icon extracts the existing seal group
from the primary master at its native 1024-unit viewBox. No logo artwork is redrawn.
`sources.json` records the official URLs, source hashes, output hashes and derivations.

The unchanged official vector masters are already bundled as
[primary SVG](../../../apps/api/assets/qr/ternopil-dew-logo.svg) and
[light SVG](../../../apps/api/assets/qr/ternopil-dew-logo-light.svg). The derived square
vector is [seal-icon.svg](seal-icon.svg). Retain these originals for larger design work.

The admin branding library stores the validated PNGs; its ZIP includes the saved primary,
light and icon images. SVG uploads remain disabled. QR renderers embed these local images
into every selected design and generate A4/A5 full-page PDFs and 4961 × 6993 px PNG/JPEG
exports at 600 dpi. The 3000 px wordmarks cover the widest logo frame at this export size
without enlarging the embedded logo. Re-download QR cards after a branding replacement;
existing printed QR links stay valid.

These files record the verified hotel defaults. Uploading another logo from Brand Settings
remains the supported way to replace it; deployment and profile provisioning must preserve
that later admin choice.
