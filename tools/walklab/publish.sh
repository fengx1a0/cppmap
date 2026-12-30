#!/bin/sh
# Run from a checkout on macOS or Linux with SSH configured. Only ports 8443 and
# /srv/cpmap-walklab are managed. The production site already owns its certificate.
set -eu
cd "$(dirname "$0")/../.."
host=${WALKLAB_IP:-111.229.150.20}
case "$host" in ''|*[!0-9.]*) echo 'Expected an IPv4 address' >&2; exit 2;; esac
remote=ubuntu@$host
python3 -B tools/walklab/build.py
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT HUP INT TERM
mkdir "$stage/check"
cp dist/walklab/index.html dist/walklab/index.html.gz "$stage/"
cp dist/walklab/check/index.html dist/walklab/check/index.html.gz "$stage/check/"
sed "s/__PUBLIC_HOST__/$host/g" tools/walklab/nginx.conf > "$stage/walklab.conf"
(
    cd "$stage"
    shasum -a 256 index.html index.html.gz check/index.html check/index.html.gz walklab.conf > manifest
    COPYFILE_DISABLE=1 tar --format=ustar -cf upload.tar index.html index.html.gz check/index.html check/index.html.gz walklab.conf manifest
)
# No uploads or endpoints in the web application. Deploy verified static files over SSH.
remote_install=$(cat <<'REMOTE_SCRIPT'
set -euo pipefail
base=/srv/cpmap-walklab
config=/etc/nginx/conf.d/cpmap-walklab.conf
mkdir -p "$base/releases"
work=$(mktemp -d "$base/releases/.stage-XXXXXXXX")
cd "$work"
tar -xf - --no-same-owner
sha256sum -c manifest
release=$(sha256sum manifest | cut -c 1-16)
chmod 755 . check
chmod 644 index.html index.html.gz check/index.html check/index.html.gz
if ! cmp -s walklab.conf "$config"; then
    if [ -e "$config" ]; then cp "$config" old.conf; fi
    install -m 644 walklab.conf "$config"
    if ! nginx -t || ! systemctl reload nginx; then
        if [ -e old.conf ]; then mv old.conf "$config"; else rm -f "$config"; fi
        exit 1
    fi
    rm -f old.conf
fi
rm -f walklab.conf manifest
cd "$base"
if [ -d "releases/$release" ]; then
    diff -qr "$work" "releases/$release"
    rm -rf "$work"
else
    mv "$work" "releases/$release"
fi
ln -s "releases/$release" ".current-$$"
mv -Tf ".current-$$" current
printf "walklab release %s\\n" "$release"
REMOTE_SCRIPT
)
ssh -o BatchMode=yes -o ConnectTimeout=10 "$remote" "sudo -n bash -ec '$remote_install'" < "$stage/upload.tar"
for page in "" "check/"; do
    curl --noproxy '*' --max-time 20 -fsS --compressed "https://$host:8443/$page" > "$stage/received"
    cmp "$stage/received" "$stage/${page}index.html"
done
printf 'https://%s:8443/\n' "$host"
