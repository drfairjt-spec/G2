#!/usr/bin/env bash
# Set up Legendin on your own Ubuntu/Debian server (static IP), with the local
# SQLite database, as a systemd service behind nginx. Run as root from the
# repository checkout:
#
#   sudo bash deploy/setup-server.sh                   # site on http://<your-ip>
#   sudo DOMAIN=example.com bash deploy/setup-server.sh  # plus HTTPS (Let's Encrypt)
#
# Safe to run again: it rebuilds, keeps .env and the database, restarts the service.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="${APP_USER:-legendin}"
DATA_DIR="${DATA_DIR:-/var/lib/legendin}"
PORT="${PORT:-3000}"
DOMAIN="${DOMAIN:-}"

[ "$(id -u)" = 0 ] || { echo "Run as root (sudo)."; exit 1; }

echo "== System packages"
apt-get update -y
apt-get install -y curl ca-certificates build-essential python3 nginx sqlite3
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
echo "node $(node -v)"

echo "== App user and data folders"
id "$APP_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$APP_USER"
mkdir -p "$DATA_DIR/uploads" "$DATA_DIR/backups"

echo "== Environment (.env)"
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  set_env() { sed -i "s|^$1=.*|$1=\"$2\"|" "$APP_DIR/.env"; grep -q "^$1=" "$APP_DIR/.env" || echo "$1=\"$2\"" >> "$APP_DIR/.env"; }
  PUBLIC_IP="$(curl -fsS https://api.ipify.org || hostname -I | awk '{print $1}')"
  set_env AUTH_SECRET "$(openssl rand -hex 32)"
  if [ -n "$DOMAIN" ]; then set_env APP_URL "https://$DOMAIN"; else set_env APP_URL "http://$PUBLIC_IP"; fi
  set_env TRUST_PROXY_HOPS 1
  set_env DB_PATH "$DATA_DIR/legendin.db"
  set_env UPLOAD_ROOT "$DATA_DIR/uploads"
  set_env BACKUP_DIR "$DATA_DIR/backups"
  set_env SEED_DEMO_DATA true
  echo "Created $APP_DIR/.env (edit it to add SMS, Gemini, Zarinpal keys)."
else
  echo "Keeping existing $APP_DIR/.env"
fi
chmod 600 "$APP_DIR/.env"

echo "== Install and build"
cd "$APP_DIR"
npm ci
npm run build
chown -R "$APP_USER:$APP_USER" "$DATA_DIR"

echo "== systemd service"
cat > /etc/systemd/system/legendin.service <<EOF
[Unit]
Description=Legendin web app
# Home server with daily power cuts: start once the network is really up after
# boot, and never stop retrying (the default gives up after 5 fast failures).
Wants=network-online.target
After=network-online.target
StartLimitIntervalSec=0

[Service]
User=$APP_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=$APP_DIR/.env
Environment=NODE_ENV=production HOST=127.0.0.1 PORT=$PORT TZ=Asia/Tehran
ExecStart=$(command -v node) build/server.cjs
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable legendin
systemctl restart legendin

echo "== watchdog (restarts a hung app or nginx; see deploy/legendin-watchdog.sh)"
install -m 755 "$APP_DIR/deploy/legendin-watchdog.sh" /usr/local/bin/legendin-watchdog
cat > /etc/systemd/system/legendin-watchdog.service <<EOF
[Unit]
Description=Legendin health check
After=legendin.service nginx.service

[Service]
Type=oneshot
Environment=PORT=$PORT
ExecStart=/usr/local/bin/legendin-watchdog
EOF
cat > /etc/systemd/system/legendin-watchdog.timer <<EOF
[Unit]
Description=Legendin health check every minute

[Timer]
OnBootSec=2min
OnUnitActiveSec=1min

[Install]
WantedBy=timers.target
EOF
systemctl daemon-reload
systemctl enable --now legendin-watchdog.timer

echo "== nginx"
cat > /etc/nginx/sites-available/legendin <<EOF
server {
  listen 80 default_server;
  listen [::]:80 default_server;
  server_name ${DOMAIN:-_};
  client_max_body_size 20m;
  location / {
    proxy_pass http://127.0.0.1:$PORT;
    proxy_set_header Host \$host;
    proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto \$scheme;
  }
}
EOF
ln -sf /etc/nginx/sites-available/legendin /etc/nginx/sites-enabled/legendin
rm -f /etc/nginx/sites-enabled/default
nginx -t && systemctl reload nginx

if command -v ufw >/dev/null && ufw status | grep -q active; then ufw allow 'Nginx Full'; fi

if [ -n "$DOMAIN" ]; then
  echo "== HTTPS for $DOMAIN"
  apt-get install -y certbot python3-certbot-nginx
  certbot --nginx -d "$DOMAIN" --non-interactive --agree-tos --register-unsafely-without-email --redirect
fi

sleep 2
curl -fsS -o /dev/null -w "Local check: HTTP %{http_code}\n" "http://127.0.0.1:$PORT/" || true
echo "Done. Logs: journalctl -u legendin -f"
