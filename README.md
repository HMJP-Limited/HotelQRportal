# HotelQR Portal

The application workspace is [`single/`](./single/) and the controlled product and
technical documentation is in [`docs-single/`](./docs-single/).

This repository's active product is one hotel-owned installation, not a shared SaaS tenant
console. The dedicated Super Admin Portal is the Hotel Super Admin's whole-hotel command centre;
the Staff Portal contains daily role-specific workflows. Both use the same hotel identity and
RBAC model. The future multi-tenant design is documentation-only under `docs-saas/`.

Start the local stack:

```sh
make up
```

If ports 3000–3003 are already in use:

```sh
HOTELQR_GUEST_PORT=3100 HOTELQR_API_PORT=3101 HOTELQR_STAFF_PORT=3102 HOTELQR_SUPERADMIN_PORT=3103 make up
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

Future multi-property research is retained in [`docs-saas/`](./docs-saas/README.md) as a planning
record only. It is not an active product, supported deployment mode, or second administration
plane for this repository.
