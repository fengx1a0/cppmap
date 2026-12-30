#!/bin/sh
# Run after the initial host and certificate setup in deploy/README.md.
set -eu
usage() {
    echo "Usage: deploy/publish.sh [--event slug] user@ssh-host [public-host]" >&2
    echo "       deploy/publish.sh --check [--event slug]" >&2
    exit 2
}
host='' public='' slug='' check=no
while [ "$#" -gt 0 ]; do
    case "$1" in
        --event)
            [ "$#" -ge 2 ] && [ -z "$slug" ] && [ -n "$2" ] || usage
            slug=$2
            shift ;;
        --check) check=yes ;;
        -*|'') usage ;;
        *)
            if [ -z "$host" ]; then host=$1
            elif [ -z "$public" ]; then public=$1
            else usage; fi ;;
    esac
    shift
done
slug=${slug:-cp33}
case "$slug" in *[!a-z0-9_-]*|[!a-z]*) usage ;; esac
if [ "$check" = yes ]; then
    [ -z "$host" ] || usage
    public=map.example
else
    [ -n "$host" ] || usage
fi
case "$host" in -*|*[!A-Za-z0-9_.@-]*) echo "Invalid SSH destination" >&2; exit 2;; esac
cd "$(dirname "$0")/.."
pack=$(mktemp -d)
trap 'rm -rf "$pack"' EXIT
python3 -B tools/build.py --event "$slug" --out "$pack/build"
event=$(python3 -B - "$slug" "$pack/build" <<'VERIFY'
from pathlib import Path
import hashlib
import json
import sys
from server.records import load_catalog

slug, out = sys.argv[1], Path(sys.argv[2])
event, points = load_catalog(out / "server", expected_event=slug.upper())
source = json.loads((Path("events") / slug / "event.json").read_text("utf-8-sig"))
page = (out / "index.html").read_bytes()
if source.get("demo") or b'<meta name="cpmap-demo"' in page:
    raise SystemExit("Demo events are for local preview only")
if source["id"] != event or f'<meta name="cpmap-event" content="{event}">'.encode() not in page:
    raise SystemExit("Map and backup catalog events differ")
if hashlib.sha256(page).hexdigest() not in (out / "sw.js").read_text("utf-8"):
    raise SystemExit("Map and offline worker differ")
if event == "CP33" and points != load_catalog()[1]:
    raise SystemExit("Unexpected change to the CP33 backup catalog")
print(event)
VERIFY
)
public=${public:-$(ssh -G "$host" 2>/dev/null | awk '$1 == "hostname" {print $2; exit}')}
case "$public" in ''|[.-]*|*[!A-Za-z0-9.-]*|*..*|*.) echo "Use an IPv4 address or DNS name" >&2; exit 2;; esac
public=$(printf '%s' "$public" | LC_ALL=C tr '[:upper:]' '[:lower:]')
mkdir -p "$pack/cpmap/check" "$pack/server" "$pack/deploy"
cp "$pack/build/index.html" "$pack/build/sw.js" "$pack/cpmap/"
cp "$pack/build/check/index.html" "$pack/cpmap/check/"
cp server/records.py "$pack/build/server/points.txt" "$pack/build/server/event.txt" "$pack/server/"
for file in nginx.conf cpmap-records.service; do
    sed -e "s/__PUBLIC_HOST__/$public/g" -e "s/__EVENT_ID__/$event/g" "deploy/$file" > "$pack/deploy/$file"
done
(
    cd "$pack"
    # Serve immutable precompressed bytes with a known length. The uncompressed
    # originals remain available for older clients and build verification.
    set -- cpmap/index.html cpmap/sw.js cpmap/check/index.html
    python3 - "$@" <<'PACK'
from pathlib import Path
import gzip
import os
import sys
for name in sys.argv[1:]:
    src = Path(name)
    dst = Path(name + '.gz')
    data = src.read_bytes()
    dst.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
    if gzip.decompress(dst.read_bytes()) != data:
        raise ValueError('Invalid gzip artifact')
    os.utime(dst, (src.stat().st_mtime, src.stat().st_mtime))
PACK
    set -- "$@" cpmap/index.html.gz cpmap/sw.js.gz cpmap/check/index.html.gz server/* deploy/*
    chmod 644 "$@"
    shasum -a 256 "$@" > files.sha256
)
version=$(shasum -a 256 "$pack/files.sha256" | cut -c1-16)
COPYFILE_DISABLE=1 tar --format=ustar -C "$pack" -cf "$pack/release.tar" cpmap server deploy files.sha256
if [ "$check" = yes ]; then
    mkdir "$pack/check"
    tar -C "$pack/check" -xf "$pack/release.tar"
    (cd "$pack/check" && shasum -a 256 -c files.sha256)
    printf 'Verified local package for %s\n' "$event"
    exit 0
fi
elevate=$(ssh "$host" 'if test "$(id -u)" != 0; then sudo -n true && printf "sudo -n "; fi')
case "$elevate" in ''|'sudo -n ') ;; *) exit 1;; esac
stage=$(ssh "$host" "${elevate}mktemp -d /srv/cpmap/releases/.incoming-$version.XXXXXX")
case "$stage" in
    /srv/cpmap/releases/.incoming-"$version".[a-zA-Z0-9][a-zA-Z0-9][a-zA-Z0-9][a-zA-Z0-9][a-zA-Z0-9][a-zA-Z0-9]) ;;
    *) echo "Invalid staging directory" >&2; exit 1;;
esac
ssh "$host" "${elevate}tar --no-same-owner -xf - -C '$stage'" < "$pack/release.tar"
ssh "$host" "${elevate}bash -se -- '$version' '$public' '$stage'" <<'REMOTE'
set -euo pipefail
cd /srv/cpmap
exec 9>.publish.lock
flock -x 9
release="releases/$1"
public=$2
stage=$3
(cd "$stage" && sha256sum -c files.sha256 && test "$(sha256sum files.sha256 | cut -c1-16)" = "$1")
if test -d "$release"; then
    (cd "$release" && sha256sum -c files.sha256)
    cmp "$stage/files.sha256" "$release/files.sha256"
    rm -rf -- "$stage"
else
    chmod 755 "$stage" "$stage/cpmap" "$stage/cpmap/check" "$stage/server" "$stage/deploy"
    mv -T "$stage" "$release"
fi
old=$(readlink current || true)
event=$(cat "$release/server/event.txt")
conf=/etc/nginx/sites-available/cpmap
unit=/etc/systemd/system/cpmap-records.service
# Keep the backup process serving in-flight writes on map-only releases.
same_backend=no
same_nginx=no
if cmp -s "$release/server/records.py" current/server/records.py &&
   cmp -s "$release/server/event.txt" current/server/event.txt &&
   cmp -s "$release/server/points.txt" current/server/points.txt &&
   cmp -s "$release/deploy/cpmap-records.service" "$unit" &&
   systemctl is-enabled --quiet cpmap-records.service &&
   systemctl is-active --quiet cpmap-records.service; then
    same_backend=yes
fi
if cmp -s "$release/deploy/nginx.conf" "$conf" && systemctl is-active --quiet nginx; then
    same_nginx=yes
fi
prev=$(mktemp -d)
cp "$conf" "$prev/nginx"
if test -f "$unit"; then cp "$unit" "$prev/service"; fi
rollback() {
    trap - ERR
    if test -z "$old"; then
        if test "$(readlink current || true)" = "$release"; then unlink current; fi
    elif test "$old" != "$release"; then
        ln -sfn "$old" .swap
        mv -Tf .swap current
    fi
    # Restore the web config even if the previous backend cannot restart.
    local failed=no
    if test "$same_nginx" != yes; then
        cp "$prev/nginx" "$conf" || failed=yes
        nginx -t && systemctl reload nginx || failed=yes
    fi
    if test "$same_backend" != yes; then
        if test -f "$prev/service"; then
            cp "$prev/service" "$unit" && systemctl daemon-reload &&
                systemctl restart cpmap-records.service || failed=yes
        else
            systemctl disable --now cpmap-records.service || true
            rm -f "$unit" && systemctl daemon-reload || failed=yes
        fi
    fi
    if test "$failed" = yes; then
        echo "Rollback incomplete, inspect $prev and systemd logs" >&2
        exit 1
    fi
    rm -rf "$prev"
    exit 1
}
trap rollback ERR
if test "$same_nginx" != yes; then install -m644 "$release/deploy/nginx.conf" "$conf"; fi
nginx -t
ln -sfn "$release" .swap
mv -Tf .swap current
test "$(readlink current)" = "$release"
if test "$same_backend" = yes; then
    echo 'Backup service unchanged.'
else
    install -m644 "$release/deploy/cpmap-records.service" "$unit"
    systemctl daemon-reload
    systemctl enable cpmap-records.service
    systemctl restart cpmap-records.service
fi
check_health() {
    local status
    for n in 1 2 3 4 5 6; do
        if status=$(curl --noproxy '*' --max-time 5 -fs -D "$prev/headers" -o "$prev/health" -w '%{http_code}' "$@") &&
            test "$status" = 200 && test "$(cat "$prev/health")" = '{"ok":true}' &&
            tr -d '\r' < "$prev/headers" | grep -Fxiq "X-CPMap-Event: $event"; then return 0; fi
        sleep 1
    done
    echo 'Backup health check failed' >&2
    return 1
}
check_health http://127.0.0.1:19163/cpmap/api/health
if test "$same_nginx" != yes; then systemctl reload nginx; fi
check_health --resolve "$public:443:127.0.0.1" "https://$public/cpmap/api/health"
# A credential-free probe must reach this event's auth check without writing.
check_sync() {
    local status sync_path=/cpmap/api/sync
    if test "$event" != CP33; then sync_path="$sync_path/$event"; fi
    for n in 1 2 3 4 5; do
        if status=$(curl --noproxy '*' --max-time 5 -sS --resolve "$public:443:127.0.0.1" \
            -H "Origin: https://$public" --data '' -o /dev/null -w '%{http_code}' "https://$public$sync_path") &&
            test "$status" = 401; then return 0; fi
        sleep 1
    done
    echo "Backup route check failed for $sync_path" >&2
    return 1
}
check_sync
verify_public_file() {
    local scheme=$1 port=$2 item=$3 expected=$4 encoding=${5:-identity}
    # A graceful reload leaves previous workers serving a few connections.
    for n in 1 2 3 4 5; do
        if curl --noproxy '*' --max-time 8 --resolve "$public:$port:127.0.0.1" -fs -H "Accept-Encoding: $encoding" \
          "$scheme://$public/cpmap/$item" -o "$prev/check" && cmp -s "$prev/check" "$expected"; then return 0; fi
        sleep 1
    done
    echo "Public check failed for $scheme /cpmap/$item" >&2
    return 1
}
for item in '' sw.js; do
    verify_public_file http 80 "$item" "$release/cpmap/${item:-index.html}"
    verify_public_file https 443 "$item" "$release/cpmap/${item:-index.html}"
    verify_public_file http 80 "$item" "$release/cpmap/${item:-index.html}.gz" gzip
    verify_public_file https 443 "$item" "$release/cpmap/${item:-index.html}.gz" gzip
done
verify_public_file https 443 'check/' "$release/cpmap/check/index.html"
verify_public_file https 443 'check/' "$release/cpmap/check/index.html.gz" gzip
trap - ERR
rm -rf "$prev"
printf '\nVerified %s for %s (previously %s)\n' "$release" "$event" "$old"
REMOTE
