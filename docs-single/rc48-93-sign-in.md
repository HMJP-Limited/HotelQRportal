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
