# Run the demo on a server

Everything runs with Docker Compose on one Linux server. Only the demo page can be reached from the internet, over HTTPS. The API, the fake payment provider, PostgreSQL and Redis stay private.

## You need

- A Linux server with Docker, the Compose plugin and Git. The running apps use about 450 MB of memory when idle, but building the images needs more, so start with 2 GB.
- A domain name with an `A` record that points to the server. Don't add an `AAAA` (IPv6) record: Docker can hide the addresses of IPv6 visitors, and then they would all share one session limit.
- A firewall that allows ports 80 and 443 from everywhere, and port 22 only from your own address.

## First start

```bash
git clone https://github.com/Shreyash019/paid-not-delivered.git
cd paid-not-delivered
cp .env.production.example .env.production
chmod 600 .env.production
```

Fill in every value in `.env.production`. The file explains each one. Choose the database passwords now: PostgreSQL reads them only on its first start.

```bash
export COMPOSE_FILE=docker-compose.prod.yml COMPOSE_ENV_FILES=.env.production
docker compose up -d --build --wait
```

Run the `export` line again in every new terminal. The other commands on this page need it.

Then open `https://` followed by your domain. The first certificate can take a minute. If it doesn't arrive, look at `docker compose logs caddy`.

If the first start fails because of a wrong value, fix it and start from nothing. **This deletes all data:** `docker compose down --volumes`.

## Update

```bash
git pull
docker compose up -d --build --wait
```

Database changes run first. If one fails, the new apps don't start. The demo is offline for a few seconds.

## Look at it

```bash
docker compose ps
docker compose logs --since 1h api worker
```

`migrate-api` and `migrate-provider` run once, so they don't show up here. Everything else should be running. `backup` turns unhealthy when the newest backup is older than 25 hours.

## Use the admin API

It is not on the internet. Open a tunnel from your own computer, using your own user and server:

```bash
ssh -L 3000:127.0.0.1:3000 user@server
```

While it is open, the API is at `http://localhost:3000` on your computer:

```bash
curl -H "Authorization: Bearer $ADMIN_API_KEY" http://localhost:3000/v1/cases
```

## Backups

Both databases are saved to `backups/` at every start and then once a day. Files older than 7 days are deleted, but only after a new backup worked.

These files are on the same server, so they don't help if you lose it. Copy them somewhere else:

```bash
scp -r user@server:paid-not-delivered/backups .
```

Go back to an earlier backup:

```bash
sh deploy/restore.sh                     # shows the backups
sh deploy/restore.sh 2026-12-26T021500Z  # restores that one
```

It asks before it changes anything, and saves the current data first. A broken backup is refused before the live data is touched.
