# RC48.93 responsive staff sign-in

The [RC48.92 responsive browser run](https://github.com/HMJP-Limited/HotelQRportal/actions/runs/52067366479/job/160993999364) recorded 110 failures. The count for company sign-in varied across runs because the browser could briefly reach the root route before the manager workspace opened.

| Affected flow | Failures | Expected behaviour |
| --- | ---: | --- |
| Company sign-in | 49 | A manager reaches Accounts after verification. The callback code and MFA form disappear. |
| Access Hub | 31 | The email or phone choice supports keyboard focus, method changes, delayed configuration and recovery. |
| Badge return in Prompt, Quiet Focus and Ivory Identity | 18 | The email or phone and password option clears the badge and PIN fields. |
| Guided identification in Prompt and Quiet Focus | 12 | Invalid identifiers stay on the first step. Users can correct them without a sign-in request. |

The guided forms validate with the staff API's identifier schema. The server retains responsibility for authentication, MFA and role checks. Local validation accepts both Nigerian and international phone formats. The existing email field carries the identifier for compatibility with older clients.

## Verification

Run from `single` with the pinned package manager.

```sh
pnpm install --frozen-lockfile
pnpm exec turbo run build --filter=@hotelqr/staff --filter=@hotelqr/superadmin
pnpm exec playwright install chromium
pnpm exec playwright test --config auth-responsive.playwright.config.ts
```

Keep all six viewports and zero retries. The original matrix has 1,056 cases with 125 existing project exclusions for checks performed at specific sizes. Twelve new cases exercise phone entry and the transition to MFA. A clean run therefore has 943 passes, 125 skips and zero failures.

For the desktop release, verify both signed RC48.92 to RC48.93 upgrade paths and rollback on test terminals. Publish the interactive Legacy Auto Setup separately from the background Legacy updater. Publishing requires no database migration or terminal reassignment.

## Release verification

The [GitHub Chromium run](https://github.com/HMJP-Limited/HotelQRportal/actions/runs/52072358822/job/161009859154) and a separate local run both recorded 943 passes and 125 project exclusions. Every failed RC48.92 case matched a pass by project, specification and test name. Line numbers changed as assertions were added.

| Viewport | Company sign-in | Access Hub | Badge return | Invalid identifier | Original failures resolved | Total passes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 320 × 568 | 9 | 5 | 3 | 2 | 19 | 153 |
| 390 × 844 | 10 | 5 | 3 | 2 | 20 | 153 |
| 768 × 1024 | 8 | 5 | 3 | 2 | 18 | 153 |
| 1024 × 768 | 9 | 5 | 3 | 2 | 19 | 153 |
| 1440 × 900 | 7 | 6 | 3 | 2 | 18 | 178 |
| 844 × 390 | 6 | 5 | 3 | 2 | 16 | 153 |
| **Total** | **49** | **31** | **18** | **12** | **110** | **943** |

Both extracted desktop renderers passed the guided sign-in checks with simulated MFA. Local validation and correction were checked in English, Nigerian Pidgin, French and Arabic. Standard and Legacy passed the signed update and rollback tests in an isolated environment. The release checks also covered the signed Legacy Auto Setup payload and both QR Admin download links.
