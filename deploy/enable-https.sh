#!/usr/bin/env bash
# فعال‌سازی HTTPS با دامنه روی همان سرور (Caddy جلوی اپ می‌نشیند). اجرا (با root):
#   حالت خودکار (گواهی را Caddy می‌گیرد):   bash deploy/enable-https.sh example.ir --caddy /root/caddy
#   با گواهی آماده (راه جایگزین):          bash deploy/enable-https.sh example.ir --caddy /root/caddy --cert /root/fullchain.pem --key /root/privkey.pem
#   گزینه‌ها: --www (ساب‌دامنه‌ی www هم)  --skip-dns-check (بررسی آی‌پی دامنه را رد کن)
# چند بار اجرا کردنش بی‌خطر است.
set -euo pipefail
SYSTEMCTL=${SYSTEMCTL:-systemctl}
CADDY_DIR=${CADDY_DIR:-/etc/caddy}
UNIT_DIR=${UNIT_DIR:-/etc/systemd/system}
ENV_FILE=${ENV_FILE:-/etc/pharmacy-merged.env}
CADDY_BIN=${CADDY_BIN:-/usr/local/bin/caddy}
DRY=${DRY:-0}
say() { echo -e "\n== $* =="; }
die() { echo "خطا: $*" >&2; exit 1; }

DOMAIN="${1:-}"; shift || true
CADDY_SRC=""; CERT=""; KEY=""; WWW=0; SKIPDNS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --caddy) CADDY_SRC="${2:-}"; shift 2;;
    --cert) CERT="${2:-}"; shift 2;;
    --key) KEY="${2:-}"; shift 2;;
    --www) WWW=1; shift;;
    --skip-dns-check) SKIPDNS=1; shift;;
    *) die "گزینه‌ی ناشناخته: $1";;
  esac
done
[ "$DRY" = 1 ] || [ "$(id -u)" = 0 ] || die "با root اجرا کنید."
echo "$DOMAIN" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || die "نام دامنه را کوچک و انگلیسی بنویسید (مثل example.ir)، بدون http و بدون اسلش."
{ [ -z "$CERT" ] && [ -z "$KEY" ]; } || { [ -f "$CERT" ] && [ -f "$KEY" ]; } || die "فایل گواهی (--cert) و کلید (--key) هر دو لازم است و باید وجود داشته باشد."
[ -f "$ENV_FILE" ] || die "اول deploy/install.sh را اجرا کنید (فایل $ENV_FILE نیست)."

say "۱) Caddy"
if [ ! -x "$CADDY_BIN" ]; then
  [ -n "$CADDY_SRC" ] && [ -f "$CADDY_SRC" ] || die "فایل Caddy را از کامپیوتر خودتان بفرستید و با --caddy مسیرش را بدهید."
  install -m 755 "$CADDY_SRC" "$CADDY_BIN"
fi
"$CADDY_BIN" version || die "فایل Caddy اجرا نمی‌شود (معماری سرور را بررسی کنید: uname -m)."

say "۲) بررسی DNS"
if [ "$SKIPDNS" = 0 ] && [ "$DRY" = 0 ]; then
  RES=$(getent ahostsv4 "$DOMAIN" | awk '{print $1}' | sort -u | tr '\n' ' ' || true)
  MINE=$(hostname -I 2>/dev/null || true)
  echo "آی‌پی دامنه: ${RES:-پیدا نشد}   آی‌پی‌های این سرور: $MINE"
  # با گواهی آماده، نصب به DNS وابسته نیست؛ پس فقط هشدار می‌دهیم. با گواهی خودکار، DNS درست شرط است.
  dnsfail() { if [ -n "$CERT" ]; then echo "هشدار: $1"; else die "$1"; fi; }
  [ -n "$RES" ] || dnsfail "دامنه هنوز به هیچ آی‌پی اشاره نمی‌کند (رکورد A ثبت نشده یا پخش نشده). تا آن موقع دامنه به این سرور نمی‌رسد."
  if [ -n "$RES" ]; then case " $MINE " in *" ${RES%% *} "*) echo "دامنه به همین سرور اشاره می‌کند ✓";; *) dnsfail "آی‌پی دامنه با آی‌پی‌های این سرور یکی نیست. اگر آی‌پی عمومی سرور با آی‌پی داخلی فرق دارد (NAT)، آی‌پی عمومی پنل را با خروجی بالا مقایسه کنید و اگر درست بود با --skip-dns-check ادامه بدهید.";; esac; fi
else echo "بررسی DNS انجام نشد."; fi

say "۳) تنظیم Caddy"
NAMES="$DOMAIN"; [ "$WWW" = 1 ] && NAMES="$DOMAIN, www.$DOMAIN"
mkdir -p "$CADDY_DIR"
TLS=""
if [ -n "$CERT" ]; then
  mkdir -p "$CADDY_DIR/certs"; cp "$CERT" "$CADDY_DIR/certs/fullchain.pem"; cp "$KEY" "$CADDY_DIR/certs/privkey.pem"
  TLS=$'\n    tls '"$CADDY_DIR"'/certs/fullchain.pem '"$CADDY_DIR"'/certs/privkey.pem'
fi
cat > "$CADDY_DIR/Caddyfile" <<CF
$NAMES {
    encode gzip$TLS
    reverse_proxy 127.0.0.1:3000
}
CF
"$CADDY_BIN" validate --config "$CADDY_DIR/Caddyfile" 2>&1 | tail -3 || die "فایل Caddyfile معتبر نیست."
if [ "$DRY" = 0 ]; then
  id caddy >/dev/null 2>&1 || useradd --system --home /var/lib/caddy --create-home --shell /usr/sbin/nologin caddy
  [ -d "$CADDY_DIR/certs" ] && { chown -R root:caddy "$CADDY_DIR/certs"; chmod 750 "$CADDY_DIR/certs"; chmod 640 "$CADDY_DIR/certs/"*; }
fi
cat > "$UNIT_DIR/caddy.service" <<UNIT
[Unit]
Description=Caddy (HTTPS برای اپ داروخانه)
After=network-online.target
Wants=network-online.target

[Service]
User=caddy
Group=caddy
Environment=HOME=/var/lib/caddy
ExecStart=$CADDY_BIN run --config $CADDY_DIR/Caddyfile
Restart=always
RestartSec=3
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE

[Install]
WantedBy=multi-user.target
UNIT

say "۴) اپ را پشت Caddy ببریم (پورت ۳۰۰۰، فقط لوکال)"
setenv() { if grep -q "^$1=" "$ENV_FILE"; then sed -i "s|^$1=.*|$1=$2|" "$ENV_FILE"; else echo "$1=$2" >> "$ENV_FILE"; fi; }
setenv PORT 3000; setenv HOST 127.0.0.1; setenv TRUST_PROXY 1
$SYSTEMCTL daemon-reload
$SYSTEMCTL restart pharmacy
$SYSTEMCTL enable caddy >/dev/null 2>&1 || true
$SYSTEMCTL restart caddy

say "۵) فایروال"
if [ "$DRY" = 0 ] && command -v ufw >/dev/null 2>&1 && ufw status | grep -q "Status: active"; then ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; echo "پورت‌های ۸۰ و ۴۴۳ باز شد."
else echo "اگر پنل سرور فایروال دارد، پورت‌های ۸۰ و ۴۴۳ را همان‌جا باز کنید."; fi

if [ "$DRY" = 0 ]; then
  say "۶) انتظار برای HTTPS (تا ۲ دقیقه)"
  for i in $(seq 1 24); do
    if curl -fsS --max-time 8 "https://$DOMAIN/healthz" >/dev/null 2>&1; then echo -e "\nHTTPS فعال شد ✓  →  https://$DOMAIN/\nبرای بررسی کامل گواهی:  bash deploy/check-https.sh $DOMAIN"; exit 0; fi
    printf '.'; sleep 5
  done
  echo -e "\nهنوز HTTPS جواب نمی‌دهد. بررسی کنید:  journalctl -u caddy -n 40 --no-pager"
  echo "اگر خطای گرفتن گواهی دیدید، راه جایگزین (گواهی از روی مک) را در راهنما انجام دهید."
  exit 1
fi
