# Deploying the public demo

> FieldOps is not online at the moment. This guide and the files in `deploy/` were tested on a local Docker stack, and are ready for when a server is set up.

This guide puts FieldOps on the server that already runs ImotSync, as a public demo at **<https://fieldops.palovtech.com>** with made-up data that resets every night. It assumes that server has been set up with ImotSync's guide (`imotsync/docs/deploy.md`, steps 1–5): the `deploy` user, the firewall (22, 80, 443), Docker, and ImotSync's stack running. If FieldOps goes first, follow those steps from that guide, then come back here.

Lines that start with `sudo` run on the server; the few that run on your own computer are marked as such.

## What runs where

```mermaid
flowchart LR
    V["Dashboard in a browser"] -- "HTTPS 443" --> E
    P["Technician app"] -- "HTTPS 443" --> E
    subgraph Server["The VPS (Docker)"]
        E["ImotSync's web: Caddy<br/>ports 80/443, certificates"]
        subgraph FieldOps["fieldops-prod (deploy/compose.yml)"]
            W["web: Caddy<br/>dashboard files"]
            A["api: REST, Socket.IO,<br/>simulated technicians"]
            D[("db: MariaDB 11.8")]
            U[("uploads volume")]
        end
        E -- "fieldops.palovtech.com<br/>network edge" --> W
        W -- "/api, /socket.io" --> A
        A --> D
        A --> U
    end
    A -- "push" --> F["Firebase Cloud Messaging"]
    Cron["cron: 00:45 backup-db.sh<br/>01:15 demo-reset.sh"] -.-> FieldOps
```

| Service | Image                                       | Role                                                                                                                                |
| ------- | ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `web`   | `fieldops-web`, built from `web/Dockerfile` | Caddy: serves the dashboard's static files and passes `/api` and `/socket.io` (WebSocket) to the API, over plain HTTP inside Docker |
| `api`   | `fieldops-api`, built from `api/Dockerfile` | The REST API, the live updates and the simulated technicians; applies pending migrations each time it starts                        |
| `db`    | `mariadb:11.8`                              | The database, on a volume; not reachable from outside the stack                                                                     |

**One server, one front door.** ImotSync's Caddy owns ports 80 and 443 and gets every certificate. FieldOps publishes nothing to the internet: its `web` container joins a shared Docker network, `edge`, and ImotSync's Caddy passes `fieldops.palovtech.com` to it. `web` also listens on `127.0.0.1:8090` for checks from the server itself.

**Demo mode** (`DEMO_MODE=true`, the default of this stack; README, Demo):

- "Try it" buttons sign visitors in as the demo dispatcher or technician, without a password.
- Every address gets per-15-minute limits (requests, changes, sign-ins) and an hourly limit on new jobs and customers.
- No email is sent: the customers are made up (the API refuses `SMTP_URL` in demo mode). Reports are still made, and open from the job.
- Positions sent by phones are not kept: visitors share one technician account, and a phone's position would show its owner to everyone. The map moves with three simulated technicians (tech2–tech4) doing rounds of their jobs all day.

Data lives in four volumes: `db_data`, `uploads` (photos, signatures, report PDFs), `caddy_data` and `caddy_config`. They survive restarts, updates and `docker compose down`; only `docker compose down -v` deletes them. The uploads volume belongs to its database (the API writes the database's name into it and refuses another's): if you ever rename the database (`DB_NAME`), start with a new volume too.

## 1. DNS

In Cloudflare, for `palovtech.com`: add an **A** record `fieldops` → the server's IPv4 address, **DNS only** (grey cloud), as for ImotSync. No AAAA record (the Docker networks have no IPv6; ImotSync's guide, step 6).

## 2. The code

As `deploy` on the server:

```bash
sudo install -d -o deploy -g deploy /opt/fieldops
git clone https://github.com/DiyanskiTY/fieldops.git /opt/fieldops
cd /opt/fieldops/deploy
```

## 3. Settings

```bash
cp .env.example .env
chmod 600 .env
nano .env
```

Fill in `JWT_SECRET`, `DB_PASSWORD`, `DB_ROOT_PASSWORD` and `SEED_DEMO_PASSWORD`; make each with `openssl rand -base64 48`. `PUBLIC_URL` stays `https://fieldops.palovtech.com`.

**Push** (optional, and needed for the video's "push arrives on the phone"): the server gets a key of its own for the Firebase service account (Firebase console → Project settings → Service accounts → Generate new private key). On your own computer:

```bash
scp fieldops-firebase-adminsdk.json deploy@SERVER_IP:/opt/fieldops/deploy/secrets/
```

Then in `.env`: `FIREBASE_SERVICE_ACCOUNT_FILE=/app/secrets/fieldops-firebase-adminsdk.json`. The folder is git-ignored and mounted read-only into the API.

## 4. The shared network and the front Caddy

Once per server:

```bash
docker network create edge
```

ImotSync's Caddy has to join `edge` and serve the FieldOps site. Make this change **in the ImotSync repository** (so a `git pull` there keeps it), push it, and pull it on the server:

- `deploy/compose.yml`, service `web`:

  ```yaml
  networks:
    - default
    - edge
  volumes:
    # (the existing Caddyfile, caddy_data and caddy_config lines stay)
    - /opt/edge-sites:/etc/caddy/sites:ro
  ```

  and at the end of the file:

  ```yaml
  networks:
    edge:
      external: true
  ```

- `deploy/Caddyfile`, as its last line: `import /etc/caddy/sites/*.caddy`

Then add the FieldOps site and restart ImotSync's Caddy:

```bash
sudo install -D -m 644 /opt/fieldops/deploy/edge.Caddyfile /opt/edge-sites/fieldops.caddy
cd /opt/imotsync && git pull && cd deploy && docker compose up -d --wait web
```

Its log shows the new certificate: `docker compose logs web | grep fieldops`.

## 5. First start

```bash
cd /opt/fieldops/deploy
docker compose up -d --build --wait
bash demo-reset.sh
curl -s http://127.0.0.1:8090/api/health
```

The health check answers `"status":"ok"`. Open <https://fieldops.palovtech.com>: the login page offers "Try as dispatcher". The map shows the three simulated technicians leaving the depot one after another.

## 6. The APK

The technician app on GitHub Releases talks to `https://fieldops.palovtech.com/api/` (android/README.md, Release). On a phone: download the APK from the release, allow installing it, open it, and tap **Try the demo**.

## 7. Nightly jobs

```bash
sudo install -d -o deploy -g deploy /var/backups/fieldops
sudo install -m 644 /opt/fieldops/deploy/fieldops.cron /etc/cron.d/fieldops
```

The first line makes the backups' folder, owned by `deploy`, who runs the jobs (only root may write in `/var/backups`). At 00:45 UTC `backup-db.sh` writes a dump to `/var/backups/fieldops` (14 days are kept). At 01:15 UTC `demo-reset.sh` loads the demo data again. These run after ImotSync's 00:30 and 01:00. The reset stops the API for a few seconds: the dashboards reconnect by themselves, shifts end (they live in the API's memory), and the simulated technicians start again from the depot. Their logs: `journalctl -t fieldops-backup`, `journalctl -t fieldops-reset`.

## 8. Updates

```bash
cd /opt/fieldops && git pull && cd deploy && docker compose up -d --build --wait
```

Migrations run as the API starts. If `deploy/edge.Caddyfile` changed, copy it again (step 4) and reload ImotSync's Caddy.

## 9. Restoring a backup

```bash
cd /opt/fieldops/deploy
docker compose stop api
gunzip -c /var/backups/fieldops/fieldops-YYYYMMDD-HHMMSS.sql.gz \
  | docker compose exec -T db sh -c 'MYSQL_PWD="$MARIADB_ROOT_PASSWORD" exec mariadb --user=root "$MARIADB_DATABASE"'
docker compose up -d --wait api
```

The dump holds the database only. Photos, signatures and reports are in the `uploads` volume; on the demo, the next reset makes them again.

## 10. When something is wrong

| What you see                   | Look at                                                                                                                                                         |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 502 at fieldops.palovtech.com  | `docker compose ps` here: is `web` up? Is ImotSync's `web` on the `edge` network (`docker network inspect edge`)?                                               |
| The API does not start         | `docker compose logs api`: a missing setting, the database, or "UPLOAD_DIR ... holds the files of database ..." after a rename (see above)                      |
| No technicians move on the map | `docker compose logs api \| grep -i simulat`: are tech2–tech4 there (`SIMULATED_TECHNICIANS`)? They leave the depot one after another within minutes of a start |
| Everyone shares one rate limit | `TRUST_PROXY_HOPS` must be 2 (ImotSync's Caddy, then this stack's); `deploy/Caddyfile` must keep `trusted_proxies`                                              |
| No push on the phone           | `FIREBASE_SERVICE_ACCOUNT_FILE` in `.env`, the file in `deploy/secrets/`, and "push: on" in `docker compose logs api \| grep listening`                         |
