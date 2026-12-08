#!/usr/bin/env bash
# انتقال داده از خروجی دو دیتابیس قدیمی (اولیه یا نهایی). اجرا (با root):
#   bash deploy/migrate.sh /root/pharmacy-db.sql /root/cheques-db.sql
# هر بار اجرا، داده‌ی فعلی اپ جدید (آزمایشی) را کامل با این دو فایل جایگزین می‌کند؛ نسخه‌ی قبلی در data/backups می‌ماند.
set -euo pipefail
APP_DIR=${APP_DIR:-/opt/pharmacy-merged}
DATA_DIR=${DATA_DIR:-/var/lib/pharmacy-merged}
SVC_USER=${SVC_USER:-pharmacy}
SYSTEMCTL=${SYSTEMCTL:-systemctl}
RUNAS=${RUNAS:-"runuser -u $SVC_USER --"}
P="${1:-}"; C="${2:-}"
[ -f "$P" ] && [ -f "$C" ] || { echo "استفاده: bash deploy/migrate.sh pharmacy-db.sql cheques-db.sql"; exit 1; }
# فایل‌ها داخل /root هستند و کاربر سرویس (pharmacy) به /root دسترسی ندارد؛ پس موقتاً به پوشه‌ای که فقط او می‌خواند کپی می‌شوند و بعد پاک می‌شوند.
STAGE=$(mktemp -d /tmp/pharmacy-import.XXXXXX)
cleanup() { rm -rf "$STAGE"; $SYSTEMCTL start pharmacy; }     # حتی اگر خطا شد: فایل موقت پاک و سرویس دوباره بالا بیاید
echo "توقف سرویس…"; $SYSTEMCTL stop pharmacy
trap cleanup EXIT
cp "$P" "$STAGE/pharmacy-db.sql"; cp "$C" "$STAGE/cheques-db.sql"
if chown -R "$SVC_USER": "$STAGE" 2>/dev/null; then chmod 700 "$STAGE"; chmod 600 "$STAGE"/*.sql; else chmod 755 "$STAGE"; chmod 644 "$STAGE"/*.sql; fi
cd "$APP_DIR"
echo "== داروخانه من =="; $RUNAS env DATA_DIR="$DATA_DIR" node tools/import-d1-sql.mjs pharmacy "$STAGE/pharmacy-db.sql" 2>&1 | grep -v -i "experimental\|trace-warnings"
echo "== مالی ==";        $RUNAS env DATA_DIR="$DATA_DIR" node tools/import-d1-sql.mjs finance "$STAGE/cheques-db.sql" 2>&1 | grep -v -i "experimental\|trace-warnings"
echo "انتقال تمام شد. بعد از اطمینان، فایل‌های .sql را از /root پاک کنید (شامل هش رمزها هستند)."
