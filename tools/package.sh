#!/usr/bin/env bash
# تغليف منصة تالين للرفع على الاستضافة:
#   taleen-vX.Y.Z.zip         تركيب جديد (فيه ملف التثبيت وملفات المصاحف)
#   taleen-update-vX.Y.Z.zip  تحديث يُرفع من لوحة المطوّر (من غير ملف التثبيت ولا ملفات المصاحف)
# الملفات في الـzip على طول من غير فولدر. الاستعمال: tools/package.sh <مجلد المصدر> <مجلد الناتج>
set -euo pipefail
SRC=$(cd "${1:-.}" && pwd); OUT=$(mkdir -p "${2:-dist}" && cd "${2:-dist}" && pwd)
VER=$(php -r 'preg_match("/T_VERSION = .([0-9.]+)./", file_get_contents($argv[1]), $m); echo $m[1];' "$SRC/server/lib/core.php")
[ -n "$VER" ] || { echo "لم أجد رقم الإصدار"; exit 1; }
STAGE=$(mktemp -d)
mkdir -p "$STAGE/pkg"
cp -r "$SRC/server" "$SRC/www" "$SRC/index.html" "$SRC/.htaccess" "$STAGE/pkg/"
# لا إعدادات ولا قواعد بيانات ولا نسخ احتياطية من جهاز التطوير
find "$STAGE/pkg/server/data" -mindepth 1 ! -name .htaccess -exec rm -rf {} + 2>/dev/null || true
# ملفات المصحّح على الهاتف (النموذج ومحرّكه) جوه التطبيق نفسه، والمنصة مش محتاجاها
rm -rf "$STAGE/pkg/www/tj"
# قائمة الملفات وبصماتها لفحص الإصدار من لوحة المطوّر
php -r '
$root = $argv[1]; $files = [];
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
foreach ($it as $f) { $p = substr($f->getPathname(), strlen($root) + 1);
  if (str_starts_with($p, "server/data/") || $p === "server/lib/manifest.json" || $p === "server/install.php") continue; $files[$p] = md5_file($f->getPathname()); }
ksort($files);
file_put_contents("$root/server/lib/manifest.json", json_encode(["app" => "taleen", "version" => $argv[2], "built" => gmdate("Y-m-d H:i") . " UTC", "files" => $files], JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
' "$STAGE/pkg" "$VER"
rm -f "$OUT/taleen-v$VER.zip" "$OUT/taleen-update-v$VER.zip"
(cd "$STAGE/pkg" && zip -qrX "$OUT/taleen-v$VER.zip" . )
(cd "$STAGE/pkg" && zip -qrX "$OUT/taleen-update-v$VER.zip" . -x 'server/install.php' -x 'www/data/*' -x 'www/fonts/*')
rm -rf "$STAGE"
echo "$VER"
