#!/usr/bin/env bash
# فونت IBM Plex Sans Arabic (OFL) را از npm می‌گیرد و فایل‌های موردنیاز را داخل public/fonts/ می‌گذارد، سپس پوشش حروف و ارقام فارسی را بررسی می‌کند.
# اجرا:  bash tools/fonts.sh     (نیاز به اینترنت)
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p public/fonts
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
( cd "$TMP" && npm init -y >/dev/null && npm install --no-audit --no-fund @fontsource/ibm-plex-sans-arabic >/dev/null )
SRC="$TMP/node_modules/@fontsource/ibm-plex-sans-arabic/files"
for w in 400 500 600 700; do
  cp "$SRC/ibm-plex-sans-arabic-arabic-$w-normal.woff2" "public/fonts/plex-arabic-$w.woff2" || { echo "فایل وزن $w پیدا نشد. محتویات:"; ls "$SRC" | head -40; exit 1; }
done
for w in 400 600; do cp "$SRC/ibm-plex-sans-arabic-latin-$w-normal.woff2" "public/fonts/plex-latin-$w.woff2"; done
node tools/check-font.mjs public/fonts/plex-arabic-400.woff2
echo "فونت آماده شد. اگر پوشش فارسی کامل بود، VERSION در public/sw.js را یکی زیاد کنید و دوباره منتشر کنید."
