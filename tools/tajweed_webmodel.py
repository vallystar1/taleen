#!/usr/bin/env python3
"""نسخة من نموذج التجويد تشتغل في onnxruntime-web: ضغط int8 للـ MatMul بس (من غير ConvInteger اللي مش موجود في الويب)،
ومقارنتها بالنموذج الأصلي على عينات التلاوة. الاستعمال: python tools/tajweed_webmodel.py <مجلد النموذج> <مجلد العينات> <الخروج.onnx>"""
import json, os, sys, glob
import numpy as np, onnxruntime as ort
from onnxruntime.quantization import quantize_dynamic, QuantType

MODEL, VEC, OUT = sys.argv[1:4]
quantize_dynamic(os.path.join(MODEL, 'model.onnx' if os.path.exists(os.path.join(MODEL, 'model.onnx')) else 'onnx/model-fp32.onnx'), OUT,
                 op_types_to_quantize=['MatMul', 'Gemm'], weight_type=QuantType.QInt8, per_channel=False)
print('الحجم:', round(os.path.getsize(OUT) / 1e6, 1), 'ميجا')
import onnx  # noqa: E402
ops = sorted({n.op_type for n in onnx.load(OUT).graph.node}); print('العمليات:', ops)
ph = json.load(open(os.path.join(MODEL, 'config.json')))['phonemes']
a = ort.InferenceSession(os.path.join(MODEL, 'onnx/model-int8.onnx'), providers=['CPUExecutionProvider'])
b = ort.InferenceSession(OUT, providers=['CPUExecutionProvider'])
f = ort.InferenceSession(os.path.join(MODEL, 'onnx/model-fp32.onnx'), providers=['CPUExecutionProvider'])
def dec(lp):
    out, prev = [], 0
    for i in lp.argmax(-1):
        if i != prev and i != 0: out.append(ph[i - 1])
        prev = i
    return ''.join(out)
import Levenshtein  # noqa: E402
tot = [0, 0, 0]
for j in sorted(glob.glob(os.path.join(VEC, '*-*-*.json'))):
    v = json.load(open(j)); mel = np.fromfile(j.replace('.json', '.mel.f32'), np.float32).reshape(v['mel_shape'])[None]
    r = np.array([0], np.int64)
    ha, hb, hf = (dec(s.run(None, {'mel': mel, 'riwaya': r})[0][0]) for s in (a, b, f))
    da, db = Levenshtein.distance(ha, hf), Levenshtein.distance(hb, hf)
    tot[0] += da; tot[1] += db; tot[2] += len(hf)
    print(os.path.basename(j), 'أصلي-int8:', da, 'ويب-int8:', db, 'من', len(hf))
print('المجموع: فرق الأصلي عن fp32', tot[0], '— فرق نسخة الويب عن fp32', tot[1], '— من', tot[2], 'حرف')
