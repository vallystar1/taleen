#!/usr/bin/env bash
# تالين — تجهيز ملف التحديث التلقائي للتطبيق: www/ota.txt (رقم الواجهة وبصمة كل ملف) و www/ota.sig (توقيعه).
# التوقيع بمفتاح توقيع التطبيق نفسه، والتطبيق بيرفض أي تحديث مش موقّع بيه.
# الاستعمال: tools/ota-sign.sh <مجلد www> <رقم الواجهة> <ملف المفتاح keystore> (كلمة المرور في المتغير KEYSTORE_PASS)
set -euo pipefail
WWW=$(cd "$1" && pwd); WEB="$2"; KS="$3"
MIN=$(tr -dc '0-9' < "$(dirname "$0")/../native/android/MIN_NATIVE")
[ -n "$WEB" ] && [ -n "$MIN" ] && [ -n "${KEYSTORE_PASS:-}" ] || { echo "ناقص: رقم الواجهة أو MIN_NATIVE أو KEYSTORE_PASS"; exit 1; }
rm -f "$WWW/ota.txt" "$WWW/ota.sig"
TXT=$(mktemp); KEY=$(mktemp); trap 'rm -f "$KEY" "$TXT"' EXIT
{
  echo "taleen-ota 1"; echo "web $WEB"; echo "native $MIN"
  (cd "$WWW" && find . -type f ! -name '.*' | sed 's#^\./##' | LC_ALL=C sort | while read -r f; do
    echo "$(sha256sum "$f" | cut -d' ' -f1) $(stat -c%s "$f") $f"; done)
} > "$TXT"
openssl pkcs12 -in "$KS" -nocerts -nodes -passin env:KEYSTORE_PASS 2>/dev/null | openssl pkey -out "$KEY"
openssl dgst -sha256 -sign "$KEY" -out "$WWW/ota.sig" "$TXT"
cp "$TXT" "$WWW/ota.txt"
echo "ota: web $WEB, native $MIN, $(($(wc -l < "$WWW/ota.txt") - 3)) files"
