#!/usr/bin/env bash
# نصب/به‌روزرسانی اپ روی سرور اوبونتو (یا هر لینوکس systemd).  اجرا (با root):
#   bash deploy/install.sh [/root/node-v22.x.x-linux-x64.tar.xz]
# چند بار اجرا کردنش بی‌خطر است و داده‌ها را پاک نمی‌کند. فقط برنامه را به‌روز می‌کند.
set -euo pipefail
APP_DIR=${APP_DIR:-/opt/pharmacy-merged}
DATA_DIR=${DATA_DIR:-/var/lib/pharmacy-merged}
SVC_USER=${SVC_USER:-pharmacy}
PORT=${PORT:-80}
SRC="$(cd "$(dirname "$0")/.." && pwd)"
NODE_TARBALL="${1:-}"
say() { echo -e "\n== $* =="; }
[ "$(id -u)" = 0 ] || { echo "این اسکریپت را با root اجرا کنید."; exit 1; }

node_ok() { command -v node >/dev/null 2>&1 && node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)'; }

say "۱) Node.js (نسخه ۲۲ یا بالاتر)"
if node_ok; then echo "Node آماده است: $(node -v)"
elif [ -n "$NODE_TARBALL" ] && [ -f "$NODE_TARBALL" ]; then
  tar -xJf "$NODE_TARBALL" -C /usr/local --strip-components=1
  node_ok || { echo "نصب Node ناموفق بود"; exit 1; }
  echo "Node نصب شد: $(node -v)"
else
  echo "Node ۲۲ نصب نیست. فایل node-v22.*-linux-x64.tar.xz را از nodejs.org روی کامپیوتر خودتان دانلود، با scp به سرور بفرستید و مسیرش را به این اسکریپت بدهید."; exit 1
fi

NODE_BIN="$(command -v node)"
say "۲) کاربر سرویس و پوشه‌ها"
id "$SVC_USER" >/dev/null 2>&1 || useradd --system --home "$DATA_DIR" --shell /usr/sbin/nologin "$SVC_USER"
mkdir -p "$APP_DIR" "$DATA_DIR"
tar -C "$SRC" --exclude=./data --exclude=./node_modules -cf - . | tar -C "$APP_DIR" -xf -
chown -R root:root "$APP_DIR"
chown -R "$SVC_USER": "$DATA_DIR"; chmod 700 "$DATA_DIR"

say "۳) تنظیمات"
if [ ! -f /etc/pharmacy-merged.env ]; then
  cat > /etc/pharmacy-merged.env <<ENV
DATA_DIR=$DATA_DIR
PORT=$PORT
HOST=0.0.0.0
TRUST_PROXY=0
ENV
  echo "فایل /etc/pharmacy-merged.env ساخته شد."
else echo "فایل تنظیمات از قبل هست و دست نخورد."; fi

say "۴) سرویس systemd"
cat > /etc/systemd/system/pharmacy.service <<UNIT
[Unit]
Description=Pharmacy merged app
After=network.target

[Service]
User=$SVC_USER
WorkingDirectory=$APP_DIR
EnvironmentFile=/etc/pharmacy-merged.env
ExecStart=$NODE_BIN server/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable pharmacy >/dev/null
systemctl restart pharmacy

say "۵) پشتیبان خودکار روزانه (ساعت ۳:۳۰، ۱۴ نسخهٔ آخر)"
cat > /etc/cron.d/pharmacy-backup <<CRON
30 3 * * * $SVC_USER cd $APP_DIR && DATA_DIR=$DATA_DIR $NODE_BIN tools/backup.mjs >/dev/null 2>&1 && find $DATA_DIR/backups -name '*.db' -mtime +14 -delete
CRON

say "۶) فایروال"
if command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then ufw allow 22/tcp >/dev/null; ufw allow "$PORT"/tcp >/dev/null; echo "پورت‌های ۲۲ و $PORT باز شد."
else echo "ufw فعال نیست؛ اگر پنل سرور فایروال دارد، پورت $PORT را همان‌جا باز کنید."; fi

say "۷) بررسی سلامت"
sleep 2
if curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null; then echo "اپ بالا است ✓"; else echo "اپ بالا نیامد. لاگ: journalctl -u pharmacy -n 50 --no-pager"; exit 1; fi
IPS=$(hostname -I 2>/dev/null || true)
echo -e "\nآدرس: http://${IPS%% *}$( [ "$PORT" = 80 ] || echo ":$PORT" )/"
