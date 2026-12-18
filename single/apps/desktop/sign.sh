#!/usr/bin/env bash
set -euo pipefail
file=${1:?PE file required}
dir=${HQR_SIGN_DIR:?Signing directory required}
timestamp=()
if [[ -n "${HQR_TIMESTAMP_URL:-}" ]]; then
  [[ "$HQR_TIMESTAMP_URL" == https://* ]] || exit 1
  timestamp=(-ts "$HQR_TIMESTAMP_URL")
fi
osslsigncode sign "${timestamp[@]}" -certs "$dir/sign.crt" -key "$dir/sign.key" -readpass "$dir/passfile" \
  -h sha256 -n 'HotelQR POS' -in "$file" -out "$file.signed"
osslsigncode verify -CAfile "$dir/root.crt" -in "$file.signed"
mv "$file.signed" "$file"
