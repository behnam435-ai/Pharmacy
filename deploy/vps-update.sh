#!/usr/bin/env bash
# استقرار خودکار یک نسخه روی سرور (اجرا با root):
#   bash deploy/vps-update.sh <tag> <release.tar.gz> [commit]
# مثال: bash deploy/vps-update.sh v12.0.0 /tmp/pharmacy-release-v12.0.0.tar.gz abc1234
# مراحل: اعتبارسنجی بسته → اجرای تست‌ها در staging → پشتیبان‌گیری از داده → نصب با install.sh →
# بررسی /healthz و /version → بازگشت خودکار کد نسخهٔ قبلی در صورت خطا.
# این اسکریپت به داده‌های /var/lib/pharmacy-merged دست نمی‌زند (فقط پشتیبان می‌گیرد).
set -Eeuo pipefail

APP_DIR=${APP_DIR:-/opt/pharmacy-merged}
DATA_DIR=${DATA_DIR:-/var/lib/pharmacy-merged}
SVC_USER=${SVC_USER:-pharmacy}
SERVICE=${SERVICE:-pharmacy}
ENV_FILE=${ENV_FILE:-/etc/pharmacy-merged.env}
BACKUP_ROOT=${BACKUP_ROOT:-/var/backups/pharmacy-merged}
KEEP_CODE_BACKUPS=${KEEP_CODE_BACKUPS:-5}

TAG="${1:-}"
ARCHIVE="${2:-}"
COMMIT="${3:-}"
say() { echo -e "\n== $* =="; }
die() { echo "خطا: $*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "این اسکریپت را با root اجرا کنید."
printf '%s' "$TAG" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+$' || die "تگ نامعتبر: $TAG"
[ -n "$ARCHIVE" ] && [ -f "$ARCHIVE" ] || die "فایل بسته پیدا نشد: $ARCHIVE"
VERSION="${TAG#v}"

# جلوگیری از اجرای هم‌زمان دو deploy
if command -v flock >/dev/null 2>&1; then
  exec 9>/var/lock/pharmacy-deploy.lock
  flock -n 9 || die "یک استقرار دیگر در حال اجراست."
fi

NODE_BIN="$(command -v node || true)"
[ -n "$NODE_BIN" ] || [ ! -x /usr/local/bin/node ] || NODE_BIN=/usr/local/bin/node
[ -n "$NODE_BIN" ] || die "Node.js پیدا نشد؛ ابتدا طبق docs/vps-guide.html نسخهٔ ۲۲ را نصب کنید."
"$NODE_BIN" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=24)?0:1)' \
  || die "Node.js باید ۲۲.۲۴ یا بالاتر باشد (الان: $($NODE_BIN -v))."

STAGE="$(mktemp -d /tmp/pharmacy-deploy.XXXXXX)"
ROLLBACK_ARCHIVE=""
cleanup() { rm -rf "$STAGE"; }
trap cleanup EXIT

say "۱) باز کردن بستهٔ $TAG"
tar -xzf "$ARCHIVE" -C "$STAGE"
SRC="$STAGE/pharmacy-merged"
for f in package.json server/index.js deploy/install.sh CHANGELOG.md; do
  [ -f "$SRC/$f" ] || die "بسته ناقص است ($f پیدا نشد)."
done
PKG_VERSION="$("$NODE_BIN" -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).version)' "$SRC/package.json")"
[ "$PKG_VERSION" = "$VERSION" ] || die "نسخهٔ package.json ($PKG_VERSION) با تگ ($TAG) یکی نیست."

say "۲) اجرای تست‌ها در staging"
(cd "$SRC" && "$NODE_BIN" --test "test/**/*.test.js") || die "تست‌ها شکست خوردند؛ هیچ تغییری روی production اعمال نشد."

say "۳) پشتیبان‌گیری از داده‌های production"
STAMP="$(date +%Y%m%d-%H%M%S)"
if [ -f "$DATA_DIR/pharmacy.db" ] && [ -f "$APP_DIR/tools/backup.mjs" ]; then
  BEFORE="$(find "$DATA_DIR/backups" -maxdepth 1 -name '*.db' 2>/dev/null | wc -l | tr -d ' ')"
  (cd "$APP_DIR" && runuser -u "$SVC_USER" -- env DATA_DIR="$DATA_DIR" "$NODE_BIN" tools/backup.mjs)
  AFTER="$(find "$DATA_DIR/backups" -maxdepth 1 -name '*.db' 2>/dev/null | wc -l | tr -d ' ')"
  [ "$AFTER" -gt "$BEFORE" ] || die "پشتیبان‌گیری موفق نبود؛ استقرار متوقف شد."
  echo "پشتیبان در $DATA_DIR/backups ساخته شد."
else
  echo "دیتابیس production یا نسخهٔ قبلی پیدا نشد؛ پشتیبان‌گیری رد شد (نصب اولیه)."
fi

say "۴) نگه‌داشتن نسخهٔ قبلی کد برای بازگشت"
if [ -f "$APP_DIR/server/index.js" ]; then
  mkdir -p "$BACKUP_ROOT"; chmod 700 "$BACKUP_ROOT"
  ROLLBACK_ARCHIVE="$BACKUP_ROOT/code-$STAMP.tar.gz"
  tar -C "$APP_DIR" -czf "$ROLLBACK_ARCHIVE" .
  ls -1t "$BACKUP_ROOT"/code-*.tar.gz 2>/dev/null | tail -n +$((KEEP_CODE_BACKUPS + 1)) | xargs -r rm -f
  echo "نسخهٔ قبلی: $ROLLBACK_ARCHIVE"
else
  echo "نصب اولیه است؛ نسخهٔ قبلی برای بازگشت وجود ندارد."
fi

say "۵) نوشتن اطلاعات نسخه و نصب برنامه"
"$NODE_BIN" -e '
  const fs = require("fs");
  const [file, version, tag, commit] = process.argv.slice(1);
  fs.writeFileSync(file, JSON.stringify({ version, tag, commit: commit || null }, null, 2) + "\n");
' "$SRC/RELEASE.json" "$VERSION" "$TAG" "$COMMIT"
# محتوای APP_DIR فقط کد برنامه است (داده‌ها در DATA_DIR و تنظیمات در ENV_FILE هستند).
# پاک‌کردن کد قبلی جلوی باقی‌ماندن فایل‌های حذف‌شده در نسخهٔ جدید را می‌گیرد؛ نسخهٔ قبلی در ROLLBACK_ARCHIVE ذخیره شده است.
if [ -d "$APP_DIR" ]; then find "$APP_DIR" -mindepth 1 -maxdepth 1 -exec rm -rf {} +; fi
if ! bash "$SRC/deploy/install.sh"; then
  echo "هشدار: deploy/install.sh با خطا تمام شد؛ بررسی سلامت و بازگشت ادامه دارد." >&2
fi

say "۶) بررسی سلامت و نسخهٔ در حال اجرا"
PORT="$(grep -E '^PORT=' "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2 || true)"
PORT="${PORT:-80}"
ok=0
for i in $(seq 1 12); do
  if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then ok=1; break; fi
  sleep 2
done
LIVE_VERSION=""
if [ "$ok" = 1 ]; then
  LIVE_VERSION="$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/version" 2>/dev/null | "$NODE_BIN" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).version||"")}catch{console.log("")}})' || true)"
fi
if [ "$ok" = 1 ] && [ "$LIVE_VERSION" = "$VERSION" ]; then
  systemctl is-active --quiet "$SERVICE" || die "سرویس $SERVICE فعال نیست."
  say "استقرار موفق بود ✓  نسخهٔ $VERSION روی سرور فعال است."
  echo "نسخهٔ قبلی برای بازگشت دستی: ${ROLLBACK_ARCHIVE:-ندارد}"
  exit 0
fi

say "۷) استقرار ناموفق بود — بازگشت به نسخهٔ قبلی کد"
echo "healthz=$ok  live_version=${LIVE_VERSION:-?}  expected=$VERSION" >&2
if [ -n "$ROLLBACK_ARCHIVE" ] && [ -f "$ROLLBACK_ARCHIVE" ]; then
  find "$APP_DIR" -mindepth 1 -maxdepth 1 -exec rm -rf {} +
  tar -C "$APP_DIR" -xzf "$ROLLBACK_ARCHIVE"
  chown -R root:root "$APP_DIR"
  systemctl restart "$SERVICE" || true
  sleep 3
  if curl -fsS --max-time 5 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then
    echo "کد نسخهٔ قبلی برگشت و سرویس بالا آمد. لاگ‌ها: journalctl -u $SERVICE -n 50 --no-pager" >&2
  else
    echo "هشدار: بازگشت کد انجام شد ولی سرویس سالم نیست؛ فوری بررسی کنید: journalctl -u $SERVICE -n 100 --no-pager" >&2
  fi
  echo "توجه: اگر نسخهٔ جدید migration دیتابیس اجرا کرده باشد، بازگشت کد به‌تنهایی کافی نیست؛ پشتیبان‌های $DATA_DIR/backups را بررسی کنید." >&2
else
  echo "نسخهٔ قبلی برای بازگشت وجود نداشت؛ بررسی دستی لازم است." >&2
fi
exit 1
