#!/bin/sh

set -eu

project_dir=$(CDPATH= cd -- "$(dirname -- "$0")/../.." && pwd)
target_file=${1:-"$project_dir/hotel.env"}
sample_file="$project_dir/hotel.env.sample"

if [ -e "$target_file" ]; then
  printf 'Refusing to overwrite existing environment file: %s\n' "$target_file" >&2
  exit 1
fi

if ! command -v openssl >/dev/null 2>&1; then
  printf 'OpenSSL is required to generate secrets.\n' >&2
  exit 1
fi

database_password=$(openssl rand -hex 24)
jwt_secret=$(openssl rand -hex 48)
qr_signing_secret=$(openssl rand -hex 48)
session_signing_secret=$(openssl rand -hex 48)
pii_encryption_key=$(openssl rand -base64 32 | tr -d '\n')
pii_encryption_key_id="hotelqr-$(openssl rand -hex 8)-v1"
bootstrap_admin_password=$(openssl rand -hex 24)
walg_libsodium_key=$(openssl rand -hex 32)

cp "$sample_file" "$target_file"
sed -i \
  -e "s/replace-with-a-random-database-password/$database_password/g" \
  -e "s/replace-with-at-least-32-random-characters/$jwt_secret/g" \
  -e "s/replace-with-an-independent-32-byte-random-secret/$qr_signing_secret/g" \
  -e "s/replace-with-an-independent-session-signing-secret/$session_signing_secret/g" \
  -e "s/replace-with-a-random-bootstrap-password/$bootstrap_admin_password/g" \
  -e "s/replace-with-64-hex-characters/$walg_libsodium_key/g" \
  "$target_file"
sed -i \
  -e "s|replace-with-base64-encoded-32-byte-key|$pii_encryption_key|g" \
  -e "s|replace-with-pii-key-id|$pii_encryption_key_id|g" \
  "$target_file"
chmod 600 "$target_file"

printf 'Created %s with generated database, signing, PII, admin, and backup encryption secrets.\n' "$target_file"
printf 'Change BOOTSTRAP_ADMIN_EMAIL before first startup; the generated password is stored in that file.\n'
printf 'Set identity, GHCR, fleet, backup, telemetry, and provider values before deployment.\n'
