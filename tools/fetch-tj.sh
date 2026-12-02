#!/usr/bin/env bash
# ملفات المصحّح على الهاتف: النموذج + محرّك onnxruntime-web + النطق المرجعي → www/tj
set -euo pipefail
ORTV=1.22.0
B=https://github.com/vallystar1/taleen/releases/download/tajweed-data-4
T=$(mktemp -d)
mkdir -p www/tj/ort www/tj/ref
# نسخة الويب: MatMul بس مضغوط (onnxruntime-web ما فيهوش ConvInteger)
curl -sfL -o www/tj/model.onnx $B/tajweed-web-int8.onnx
curl -sfL -o www/tj/config.json $B/tajweed-config.json
curl -sfL -o "$T/ref.zip" $B/tajweed-ref-hafs.zip
unzip -qo "$T/ref.zip" -d "$T/r" && cp "$T"/r/ref/hafs/*.json www/tj/ref/
(cd "$T" && npm init -y >/dev/null && npm install --silent onnxruntime-web@$ORTV)
D="$T/node_modules/onnxruntime-web/dist"; ls "$D"
cp "$D/ort.wasm.min.js" "$D/ort-wasm-simd-threaded.wasm" "$D/ort-wasm-simd-threaded.mjs" www/tj/ort/
echo "ref: $(ls www/tj/ref | wc -l) سورة"; du -sh www/tj www/tj/*
