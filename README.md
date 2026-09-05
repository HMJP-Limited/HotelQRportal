# HotelQR Portal

The application workspace is [`single/`](./single/) and the controlled product and
technical documentation is in [`docs-single/`](./docs-single/).

Start the local stack:

```sh
make up
```

If ports 3000–3002 are already in use:

```sh
HOTELQR_GUEST_PORT=3100 HOTELQR_API_PORT=3101 HOTELQR_STAFF_PORT=3102 make up
```

Run the repository gates:

```sh
make verify
```

On a minimal host without GNU Make, run `./scripts/verify.sh` directly.

See [`IMPLEMENTATION-STATUS.md`](./IMPLEMENTATION-STATUS.md) for the verified current
state and the ordered next work. The roadmap and SRS remain the source of truth for
scope; implementation status must not be inferred from scaffolded route names alone.
The requirement-by-requirement evidence register and its open-gap report live in
[`docs-evidence/`](./docs-evidence/README.md).

The production fleet overlay and operator runbooks are under
[`single/config/fleet/`](./single/config/fleet/README.md) and
[`single/config/backup/`](./single/config/backup/README.md). They require real GHCR,
Portainer, backup, telemetry, and canary values; sample placeholders are intentionally
rejected.

The optional centrally operated, group-isolated SaaS variant is documented in
[`docs-saas/`](./docs-saas/README.md). It consolidates properties belonging to one hotel group; it
does not place unrelated legal operators behind shared cluster-level provider credentials.
