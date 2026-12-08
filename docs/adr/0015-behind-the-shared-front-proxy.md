# 15. Deployed behind the server's shared front proxy

Status: accepted, 2026-12-08

## Context

FieldOps' demo runs on the same small VPS as ImotSync's. ImotSync's Caddy already publishes ports 80 and 443 and gets its certificates; two stacks cannot both bind them.

## Decision

- ImotSync's Caddy is the server's front door. It joins a shared external Docker network, `edge`, imports one site file per app from `/opt/edge-sites`, and passes `fieldops.palovtech.com` to FieldOps' `web` container (`deploy/edge.Caddyfile`). It gets the certificate.
- FieldOps' stack (`deploy/compose.yml`) publishes nothing to the internet. Its own Caddy serves the dashboard and passes `/api` and `/socket.io` to the API over plain HTTP inside Docker, and listens on `127.0.0.1:8090` for checks from the server.
- Two proxies stand in front of the API: FieldOps' Caddy keeps the address the front Caddy put in `X-Forwarded-For` (`trusted_proxies private_ranges`), and the API trusts two hops (`TRUST_PROXY_HOPS=2`), so its rate limits count each visitor.
- Backups and the nightly reset are FieldOps' own scripts and cron file, timed after ImotSync's.

## Consequences

- One certificate manager and one open pair of ports for every app on the server; adding an app is a site file and a network.
- The front Caddy's configuration lives in ImotSync's repository; `docs/deploy.md` says what to add there.
- The whole stack can run on a developer's PC as it runs on the server (`docker network create edge`, then `docker compose up`), which is how it was checked before the VPS was bought.
