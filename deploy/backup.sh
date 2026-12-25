#!/bin/sh
# Backs up both databases now and then every day, and keeps 7 days.
# With "once" it makes one backup and stops.
set -u
umask 077

backup() {
  name="/backups/$(date -u +%Y-%m-%dT%H%M%SZ)"
  rm -f /backups/*.partial
  # The provider first. An order it doesn't have yet is harmless, but a payment
  # for an order that we don't have would be reported as an unknown order.
  pg_dump --format=custom --file="$name.fake_provider.partial" fake_provider &&
    pg_dump --format=custom --file="$name.pnd.partial" pnd &&
    mv "$name.fake_provider.partial" "$name.fake_provider.dump" &&
    mv "$name.pnd.partial" "$name.pnd.dump" &&
    echo "Saved $name" &&
    # Only after a good backup, so failures never use up the old ones.
    find /backups -name '*.dump' -mtime +6 -delete
}

if [ "${1:-}" = once ]; then
  backup
  exit
fi

while true; do
  if backup; then
    sleep 86400
  else
    echo 'Backup failed. Trying again in an hour.' >&2
    sleep 3600
  fi
done
