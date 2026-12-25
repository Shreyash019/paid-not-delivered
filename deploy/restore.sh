#!/bin/sh
# Puts both databases back to an earlier backup.
#   sh deploy/restore.sh                      shows the backups
#   sh deploy/restore.sh 2026-12-26T021500Z   restores that one
set -eu
cd "$(dirname "$0")/.."
export COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
export COMPOSE_ENV_FILES="${COMPOSE_ENV_FILES:-.env.production}"

in_backup() {
  docker compose exec -T backup "$@"
}

if [ $# -ne 1 ]; then
  echo 'Backups:'
  in_backup sh -c 'cd /backups && ls *.pnd.dump' </dev/null | sed 's/\.pnd\.dump$//'
  exit
fi

printf 'Everything saved after %s will be removed. Type "restore" to go on: ' "$1"
read -r answer
if [ "$answer" != restore ]; then
  echo 'Nothing was changed.'
  exit 1
fi

# First into new databases. If a backup is broken we stop here, and the live
# data was not touched.
echo 'Reading the backup...'
in_backup sh -eu -s "$1" <<'SH'
for db in pnd fake_provider; do
  dropdb --if-exists --force "${db}_restored"
  createdb --owner="$db" "${db}_restored"
  psql --quiet --set ON_ERROR_STOP=1 --dbname="${db}_restored" \
    --command="REVOKE ALL ON DATABASE ${db}_restored FROM PUBLIC"
  pg_restore --single-transaction --exit-on-error --no-owner --role="$db" \
    --dbname="${db}_restored" "/backups/$1.$db.dump"
done
SH

echo 'Stopping the apps and saving the current data...'
docker compose stop demo-web api worker fake-provider
in_backup sh /deploy/backup.sh once </dev/null

in_backup sh -eu -s <<'SH'
for db in pnd fake_provider; do
  dropdb --force "$db"
  psql --quiet --set ON_ERROR_STOP=1 --dbname=postgres \
    --command="ALTER DATABASE ${db}_restored RENAME TO $db"
done
SH

# Also runs any migration that is newer than the backup.
docker compose up -d --wait
echo "Restored $1."
