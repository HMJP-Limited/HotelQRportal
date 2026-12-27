# RC48.92 dependency review

The baseline is `ceeb0bd1` on main. The release line at `bf0e454d` already
included the Vite, es-toolkit and DOM upgrades, and had replaced Legacy
Undici with node-fetch. RC48.92 carries those changes into main with the
remaining updates. No database migration or terminal assignment is required.

## Advisory coverage

On 27 December 2026, the two original lockfiles matched 47 active public
GitHub advisories across 16 packages. The initial repository warning listed
46 alerts. GitHub later reported 50 on the default branch, including one
critical, nine high, 32 moderate and eight low. The public dependency graph
listed Next.js 15.5.28 twice, accounting for three repeated moderate findings.
The table groups by public advisory ID and severity, excluding withdrawn
duplicates. Private Dependabot alert numbers were unavailable.
The updated package versions returned no active matches. Semver 6 is a
separate, unaffected dependency line.

## Verification and maintenance

Run from `single` with the pinned pnpm version and Node 22.

```sh
pnpm install --frozen-lockfile
pnpm audit --audit-level low
npm --prefix apps/desktop/legacy ci --ignore-scripts --omit=optional --no-audit
npm --prefix apps/desktop/legacy audit --package-lock-only --audit-level=low
node --test scripts/dependency-security.test.mjs scripts/legacy-dependency.test.mjs
```

- The CI checks cover development dependencies, production dependencies
  and the independent Legacy npm lockfile. No advisories are suppressed.
- BullMQ 5.81.3 depends on cron-parser 4. The scoped override selects 5.11.0.
  The accompanying pnpm patch updates both scheduler implementations and
  their types. Keep the pin and patch together until a compatible BullMQ
  release uses the new parser API. Run both scheduling paths with Lagos
  time and end dates when upgrading.
- Rebuild the guest standalone server and the API production dependency
  tree. Verify the installed Next.js version, Prisma client and recurring
  jobs before deployment. Rebuild the staff and admin portals and check
  the signed Standard, Legacy update and Auto Setup packages independently.
- Publishing makes the installers available for approval. Keep existing
  assignments and rollback releases intact.

## Affected dependencies


| Priority | Dependency | Previous version | RC48.92 | GitHub advisories |
|---|---|---|---|---|
| Critical | vite | 6.4.5 | 6.4.6 | [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7) |
| High | @fastify/busboy | 2.1.1 | Removed | [GHSA-x8mw-p69m-v3mx](https://github.com/advisories/GHSA-x8mw-p69m-v3mx) |
| High | domutils | 3.2.2 | 4.1.0 | [GHSA-42h4-gpjh-8xhf](https://github.com/advisories/GHSA-42h4-gpjh-8xhf), [GHSA-67qx-9g9r-35qr](https://github.com/advisories/GHSA-67qx-9g9r-35qr) |
| High | es-toolkit | 1.51.0 | 1.53.1 | [GHSA-mc5p-3gj7-h877](https://github.com/advisories/GHSA-mc5p-3gj7-h877) |
| High | undici | 5.29.0 | Removed | [GHSA-2m5v-pch6-74hx](https://github.com/advisories/GHSA-2m5v-pch6-74hx), [GHSA-qrxm-fqhp-jwvm](https://github.com/advisories/GHSA-qrxm-fqhp-jwvm), [GHSA-v9p9-hfj2-hcw8](https://github.com/advisories/GHSA-v9p9-hfj2-hcw8), [GHSA-vrm6-8vpv-qv8q](https://github.com/advisories/GHSA-vrm6-8vpv-qv8q), [GHSA-vxpw-j846-p89q](https://github.com/advisories/GHSA-vxpw-j846-p89q) |
| Medium | @fastify/busboy | 2.1.1 | Removed | [GHSA-gxm5-99cw-xjw9](https://github.com/advisories/GHSA-gxm5-99cw-xjw9) |
| Medium | cron-parser | 4.9.0 | 5.11.0 | [GHSA-r9w7-75q6-r884](https://github.com/advisories/GHSA-r9w7-75q6-r884) |
| Medium | css-what | 6.2.2 | 8.1.0 | [GHSA-2xp8-p559-r942](https://github.com/advisories/GHSA-2xp8-p559-r942), [GHSA-4x64-245j-54h4](https://github.com/advisories/GHSA-4x64-245j-54h4), [GHSA-9j36-46c5-8qff](https://github.com/advisories/GHSA-9j36-46c5-8qff) |
| Medium | domutils | 3.2.2 | 4.1.0 | [GHSA-5pwf-qwq7-cwxj](https://github.com/advisories/GHSA-5pwf-qwq7-cwxj), [GHSA-f3vc-4w2g-4762](https://github.com/advisories/GHSA-f3vc-4w2g-4762), [GHSA-pvqx-4ghw-x6gp](https://github.com/advisories/GHSA-pvqx-4ghw-x6gp), [GHSA-qx47-vpjg-465w](https://github.com/advisories/GHSA-qx47-vpjg-465w) |
| Medium | fast-xml-parser | 5.11.1 | 5.12.1 | [GHSA-7cfw-w2rf-f3jc](https://github.com/advisories/GHSA-7cfw-w2rf-f3jc) |
| Medium | glob | 14.0.3 | 14.0.6 | [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g), [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) |
| Medium | next | 15.5.28 | 15.5.29 | [GHSA-7qx7-33qx-rqx2](https://github.com/advisories/GHSA-7qx7-33qx-rqx2), [GHSA-f3mh-rxg3-f5g2](https://github.com/advisories/GHSA-f3mh-rxg3-f5g2), [GHSA-pc58-hwjq-p385](https://github.com/advisories/GHSA-pc58-hwjq-p385) |
| Medium | node-forge | 1.4.2 | 1.4.4 | [GHSA-6cv4-p8m7-4r25](https://github.com/advisories/GHSA-6cv4-p8m7-4r25), [GHSA-j8rw-jp99-435v](https://github.com/advisories/GHSA-j8rw-jp99-435v), [GHSA-w4xr-hqv8-ch44](https://github.com/advisories/GHSA-w4xr-hqv8-ch44) |
| Medium | postcss-selector-parser | 6.1.5 | 6.1.6 | [GHSA-67xj-gfww-g738](https://github.com/advisories/GHSA-67xj-gfww-g738) |
| Medium | semver | 7.8.5 | 6.3.2, 7.8.6 | [GHSA-rfgr-cjwv-66j6](https://github.com/advisories/GHSA-rfgr-cjwv-66j6) |
| Medium | terser | 5.50.0 | 5.51.3 | [GHSA-6jpm-p5cq-9q44](https://github.com/advisories/GHSA-6jpm-p5cq-9q44) |
| Medium | undici | 5.29.0 | Removed | [GHSA-2mjp-6q6p-2qxm](https://github.com/advisories/GHSA-2mjp-6q6p-2qxm), [GHSA-4992-7rv2-5pvq](https://github.com/advisories/GHSA-4992-7rv2-5pvq), [GHSA-8xcm-r25x-g524](https://github.com/advisories/GHSA-8xcm-r25x-g524), [GHSA-9fm3-97px-rjf6](https://github.com/advisories/GHSA-9fm3-97px-rjf6), [GHSA-g9mf-h72j-4rw9](https://github.com/advisories/GHSA-g9mf-h72j-4rw9), [GHSA-m8rv-5g2x-5cg5](https://github.com/advisories/GHSA-m8rv-5g2x-5cg5), [GHSA-p88m-4jfj-68fv](https://github.com/advisories/GHSA-p88m-4jfj-68fv), [GHSA-v3r7-h72x-cjcm](https://github.com/advisories/GHSA-v3r7-h72x-cjcm) |
| Low | fast-xml-parser | 5.11.1 | 5.12.1 | [GHSA-474x-hrwr-fgx4](https://github.com/advisories/GHSA-474x-hrwr-fgx4) |
| Low | hono | 4.13.23 | 4.13.26 | [GHSA-fchq-xxfc-3c5m](https://github.com/advisories/GHSA-fchq-xxfc-3c5m) |
| Low | minimatch | 11.0.8 | 11.0.10 | [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w) |
| Low | node-forge | 1.4.2 | 1.4.4 | [GHSA-6889-vf6x-f3g5](https://github.com/advisories/GHSA-6889-vf6x-f3g5), [GHSA-w73w-hhm4-q25p](https://github.com/advisories/GHSA-w73w-hhm4-q25p) |
| Low | undici | 5.29.0 | Removed | [GHSA-35p6-xmwp-9g52](https://github.com/advisories/GHSA-35p6-xmwp-9g52), [GHSA-g8m3-5g58-fq7m](https://github.com/advisories/GHSA-g8m3-5g58-fq7m), [GHSA-r53p-7pc4-xj5r](https://github.com/advisories/GHSA-r53p-7pc4-xj5r) |
