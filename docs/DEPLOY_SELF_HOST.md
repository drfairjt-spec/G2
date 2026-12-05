# Run on your own server (static IP)

Plain Node + the local SQLite file (`better-sqlite3`), the app's original
database. No Turso, no Vercel. Tested on Ubuntu 22.04/24.04 and Debian 12.

## Install

```sh
git clone https://github.com/drfairjt-spec/G2.git /opt/legendin
cd /opt/legendin
sudo bash deploy/setup-server.sh
```

With a domain pointed at the IP (A record), add HTTPS:

```sh
sudo DOMAIN=example.com bash deploy/setup-server.sh
```

The script installs Node 22, nginx and build tools, creates `.env` (random
`AUTH_SECRET`, data under `/var/lib/legendin`), builds, and starts the
`legendin` systemd service behind nginx on port 80 (443 with a domain).
The app itself listens on `127.0.0.1:3000` only, so it is reachable just
through nginx; do not forward port 3000 on the router.

## Router / firewall

Open TCP 80 (and 443) to the machine. If it sits behind a home/office router,
forward those ports to its LAN address.

## Settings

Edit `/opt/legendin/.env`, then `sudo systemctl restart legendin`:

- `SMS_PROVIDER=kavenegar`, `SMS_API_KEY`, `KAVENEGAR_*`: real login codes.
  Until set, production refuses logins (no code is delivered).
- `GEMINI_API_KEY`, `ZARINPAL_MERCHANT_ID`: optional.
- Remove `SEED_DEMO_DATA` once real data goes in.

## Everyday

```sh
sudo journalctl -u legendin -f      # logs
cd /opt/legendin && sudo git pull && sudo bash deploy/setup-server.sh   # update
```

Database: `/var/lib/legendin/legendin.db`; nightly copies in
`/var/lib/legendin/backups`. Copy those off the machine too (see RESTORE.md).
