# Contributing

Start with [status](IMPLEMENTATION-STATUS.md), [setup](docs/getting-started.md), [architecture](docs/architecture.md) and [testing](docs/testing-and-evidence.md). Read the relevant original SRS acceptance conditions before changing behaviour.

Use committed Node/pnpm versions and the frozen lockfile. Keep migrations, schema, contracts and consumers consistent. Money remains integer minor units; prices, authorization and transitions belong on the API. Preserve session scope, MFA, callback verification, audit immutability and tenant/resource boundaries.

Work on a focused branch and attach evidence for the exact commit. Run formatting, builds, lint, typecheck, unit/integration/browser checks and relevant security/infra gates. Never bypass a failing security check, replace a real screenshot with a mockup, infer provider certification from fixture data or describe an Expo export as a device installation.

Update README progress, justified requirement evidence, guides and screenshots together. Run `python3 scripts/docs/generate.py --check`. Review images for secrets, identity, payment data and misleading labels. Do not commit environment files, raw logs, database dumps, credentials, dependencies or build exports. API/worker documentation should link contract/test/configuration evidence rather than inventing dashboards. A documentation PR does not authorize production deployment.
