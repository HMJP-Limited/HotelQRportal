# Hotel provisioning

Create the production environment file from the repository root:

```sh
./config/hotel/provision.sh
```

The script creates `hotel.env` with generated PostgreSQL, JWT, and WAL-G client-side
encryption secrets and refuses to overwrite an existing file. Review every `replace-me`
value and add provider credentials before running the local production template:

```sh
docker compose up --build -d
```

For a fleet/canary host, follow [`../fleet/README.md`](../fleet/README.md) and deploy with
both `docker-compose.yml` and `docker-compose.fleet.yml`. The fleet preflight blocks startup
until registry image paths, Portainer/Diun values, and encrypted off-host backup values are
complete.

Database migrations run as a one-shot service and must finish successfully before the API
starts. Keep `hotel.env` readable only by the deployment user, vault its secrets, and keep
it out of source control.

For local development, ports default to guest `3000`, API `3001`, and staff
`3002`. If those ports are occupied, override `HOTELQR_GUEST_PORT`,
`HOTELQR_API_PORT`, and `HOTELQR_STAFF_PORT` when starting Compose.
