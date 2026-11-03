# QR print assets

The Cormorant Garamond and Inter font files are covered by the adjacent SIL Open Font
License files. The renderer uses the Medium faces for QR cards; the Regular faces remain
available to existing outlining callers.

`ternopil-dew-monogram.svg` contains the unchanged `mono-T`, `mono-D` and `mono-sparkle`
paths from the bundled `ternopil-dew-logo.svg`. Its view box isolates those paths without
changing their proportions. The print renderer adds a circle and readable outlined
hotel name/subtitle in the current palette's main text colour. The small circular seal
inscriptions and pale-gold subtitle from the full wordmark are not used on QR cards.
The full original wordmarks remain bundled for other application uses.

These are trusted local vector assets. The renderer never fetches a logo, font or SVG
from a remote URL while generating a card.
