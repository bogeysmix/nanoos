# Brand

The dashboard carries two names, NANOOS and the University of Washington. `shared/src/brand.tsx` holds
the names and the band at the top of both apps; `shared/src/styles.css` holds the colors and fonts.

## Still needs approval

**Neither organization has approved this look yet.** The names are set in type and no logo is used.

- **University of Washington.** Its guidelines do not allow other marks to be combined with the UW
  signature system, so the Block W and the signature are not used here. Ask uwbrand@uw.edu before launch.
  https://www.washington.edu/brand/
- **NANOOS** offers its logo for download without stating terms of use. Ask before using it.
  https://www.nanoos.org/about_nanoos/logo.php

When a logo is approved, it goes in `CoBrand` in `shared/src/brand.tsx` and appears in both apps.

## Colors

| Name | Value | Where it comes from | Used for |
|---|---|---|---|
| Husky Purple | `#32006e` | UW brand palette | The UW half of the band, pressed buttons |
| Spirit Purple | `#4b2e83` | UW brand palette | Main buttons, the current page in the console |
| Husky Gold | `#e8e3d3` | UW brand palette (web) | Labels for things that are planned |
| Heritage Gold | `#85754d` | UW brand palette | Not used yet |
| Navy | `#0c324e` | Measured from the NANOOS logo | Text, the NANOOS half of the band, the hero |
| Crimson | `#a62c47` | Measured from the NANOOS logo | The current page on the public site, errors |
| Blue | `#0088bd` | Measured from the NANOOS logo | Lines and the focus outline |

Links use `#006a94`, the NANOOS blue darkened until it is readable on white.

## Type

Encode Sans for headings and Open Sans for text. Both are UW brand fonts, both are open source, and both
are served with the apps, so no visitor's browser calls a font service.
