#!/usr/bin/env bash
# بررسی اینکه گواهی HTTPS دامنه درست صادر و نصب شده است. روی مک یا سرور اجرا می‌شود (نیاز به root ندارد):
#   bash deploy/check-https.sh example.ir
# گزینه‌ها: --ip 1.2.3.4 (به‌جای DNS مستقیم به این آی‌پی وصل شود)   --port 443   --cafile ca.pem (فقط برای آزمایش)
# خروجی ۰ یعنی همه‌چیز درست است.
set -uo pipefail
DOMAIN="${1:-}"; shift || true
IP=""; PORT=443; CAFILE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ip) IP="${2:-}"; shift 2;;
    --port) PORT="${2:-}"; shift 2;;
    --cafile) CAFILE="${2:-}"; shift 2;;
    *) echo "گزینه‌ی ناشناخته: $1"; exit 2;;
  esac
done
echo "$DOMAIN" | grep -Eq '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$' || { echo "استفاده: bash deploy/check-https.sh example.ir"; exit 2; }
FAIL=0
ok()   { echo "✓ $*"; }
bad()  { echo "✗ $*"; FAIL=1; }
warn() { echo "! $*"; }

echo "== بررسی HTTPS برای $DOMAIN =="
# ۱) DNS
if [ -n "$IP" ]; then TARGET="$IP"; ok "با آی‌پی دستی $IP بررسی می‌شود (DNS رد شد)."
else
  if command -v dig >/dev/null 2>&1; then RES=$(dig +short A "$DOMAIN" 2>/dev/null | grep -E '^[0-9.]+$' | head -1)
  else RES=$(getent hosts "$DOMAIN" 2>/dev/null | awk '{print $1}' | head -1); fi
  if [ -n "${RES:-}" ]; then ok "DNS: $DOMAIN ← $RES"; TARGET="$RES"
  else bad "DNS: دامنه هنوز به هیچ آی‌پی اشاره نمی‌کند (رکورد A ثبت نشده یا پخش نشده)."; echo; echo "نتیجه: ناموفق"; exit 1; fi
fi

# ۲) خود گواهی که سرور می‌دهد
CERT=$(echo | openssl s_client -connect "$TARGET:$PORT" -servername "$DOMAIN" 2>/dev/null | openssl x509 2>/dev/null)
if [ -z "$CERT" ]; then
  bad "اتصال TLS به $TARGET:$PORT برقرار نشد (پورت $PORT بسته است، فایروال پنل، یا Caddy بالا نیامده)."
  echo; echo "نتیجه: ناموفق"; exit 1
fi
SUBJ=$(echo "$CERT" | openssl x509 -noout -subject 2>/dev/null | sed 's/^subject= *//')
ISS=$(echo "$CERT" | openssl x509 -noout -issuer 2>/dev/null | sed 's/^issuer= *//')
NA=$(echo "$CERT" | openssl x509 -noout -enddate 2>/dev/null | sed 's/^notAfter=//')
echo "  صادرشده برای: $SUBJ"; echo "  صادرکننده:   $ISS"; echo "  اعتبار تا:    $NA"
echo "$CERT" | openssl x509 -noout -text 2>/dev/null | grep -A1 "Subject Alternative Name" | grep -q "DNS:$DOMAIN" \
  && ok "گواهی برای همین دامنه ($DOMAIN) صادر شده است." \
  || bad "نام $DOMAIN در گواهی نیست (گواهی برای دامنه‌ی دیگری یا بدون www/با www است)."
if echo "$CERT" | openssl x509 -noout -checkend 0 >/dev/null 2>&1; then
  if echo "$CERT" | openssl x509 -noout -checkend 2592000 >/dev/null 2>&1; then ok "مدت اعتبار: بیش از ۳۰ روز مانده."
  else warn "کمتر از ۳۰ روز به پایان گواهی مانده؛ زمان تمدید است."; fi
else bad "گواهی منقضی شده است."; fi
[ "$ISS" = "$SUBJ" ] && bad "گواهی «خودامضا» است و مرورگر گوشی آن را نمی‌پذیرد."

# ۳) اعتماد مرورگر/سیستم + جواب اپ
CURLOPTS=(-sS --max-time 12 -o /dev/null -w '%{http_code}')
[ -n "$CAFILE" ] && CURLOPTS+=(--cacert "$CAFILE")
[ -n "$IP" ] && CURLOPTS+=(--resolve "$DOMAIN:$PORT:$IP")
CODE=$(curl "${CURLOPTS[@]}" "https://$DOMAIN:$PORT/healthz" 2>/tmp/check-https.err); RC=$?
case $RC in
  0) [ "$CODE" = 200 ] && ok "اتصال امن موفق است و اپ جواب می‌دهد (HTTP 200). مرورگر گواهی را معتبر می‌داند." || bad "اتصال امن برقرار است ولی اپ کد $CODE داد (سرویس اپ را بررسی کنید: journalctl -u pharmacy)." ;;
  60|51|58|59|77|83) bad "مرورگر گواهی را قبول نمی‌کند (نام دامنه نمی‌خواند، گواهی از مرجع نامعتبر است، یا زنجیره‌ی گواهی/fullchain ناقص است). پیام فنی: $(head -1 /tmp/check-https.err | cut -c1-170)" ;;
  35|56) bad "اتصال TLS در میانه قطع شد (گواهی/کلید ناجور یا تنظیم Caddy)." ;;
  28) bad "زمان اتصال تمام شد (فایروال یا شبکه)." ;;
  7)  bad "اتصال برقرار نشد." ;;
  *)  bad "خطای curl شماره $RC: $(head -1 /tmp/check-https.err | cut -c1-170)" ;;
esac
rm -f /tmp/check-https.err
echo
if [ "$FAIL" = 0 ]; then echo "نتیجه: همه‌چیز درست است ✓"; exit 0; else echo "نتیجه: ناموفق"; exit 1; fi
