#!/bin/sh
set -eu
umask 077
cd /var/backups/hainan-pilot
stamp=$(date -u +%Y%m%dT%H%M%SZ)
mkdir "$stamp.partial"
cd "$stamp.partial"
for db in hainan_uplink hainan_replay; do
 pg_dump --format=custom --file="$db.dump" "$db"
 pg_restore --list "$db.dump" >/dev/null
done
sha256sum *.dump > SHA256SUMS
cd ..
mv -T "$stamp.partial" "$stamp"
