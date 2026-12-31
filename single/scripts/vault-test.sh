set -eu
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir "$t/a" "$t/b"
head -c 32 /dev/urandom >"$t/key"
printf '{"keyFile":"%s/key","stores":[{"directory":"%s/a"},{"directory":"%s/b"}]}' "$t" "$t" "$t" >"$t/profile"
echo test >"$t/data"
vault(){ node apps/api/vault.mjs "$1" "$t/profile" "$2" "$(sha256sum "$t/data"|cut -c1-64)"; }
vault save "$t/data"
echo broken >"$(find "$t/a" -name '*.gcm')"
if vault verify "$t/data";then exit 1;fi
vault restore "$t/out"
cmp "$t/data" "$t/out"
if vault restore "$t/out";then exit 1;fi
