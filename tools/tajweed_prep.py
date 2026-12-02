#!/usr/bin/env python3
"""تالين — تجهيز بيانات التصحيح على الموبايل (يشتغل على GitHub).

1) النطق المرجعي لكل آيات المصحف برواية حفص (من محرك HisnLabs imam.expected):
   out/ref/hafs/<سورة>.json = [[phonemes, [s,e,...] لكل كلمة, units], ...] لكل آية
2) عينات اختبار: صوت 16k + mel + ما سمعه النموذج + ملاحظات المحرك، عشان نطابق كود الموبايل بالأصل.

الاستعمال: python tools/tajweed_prep.py <مجلد النموذج> <مجلد العينات mp3> <مجلد الخروج>
"""
import json
import os
import subprocess
import sys
import time
import wave

import numpy as np

MODEL, CLIPS, OUT = sys.argv[1:4]
sys.path.insert(0, MODEL)
os.chdir(MODEL)
import imam  # noqa: E402
from inference import hear  # noqa: E402
from quran_transcript import Aya  # noqa: E402
from faster_whisper.feature_extractor import FeatureExtractor  # noqa: E402

KINDS = ['madd', 'qalqalah', 'ikhfa', 'iqlab', 'ghunnah', 'idgham_ghunnah', 'shadda', 'idgham']
RULES = [''] + list(imam.MADD.keys())

os.makedirs(f"{OUT}/ref/hafs", exist_ok=True)
t0, n_ayat, errors = time.time(), 0, []
for s in range(1, 115):
    first = Aya(s, 1).get()
    rows = []
    for a in range(1, first.num_ayat_in_sura + 1):
        words = Aya(s, a).get().uthmani.split(' ')
        try:
            r = imam.expected(words)
            spans = [x for sp in r.spans for x in sp]
            units = [[u.s, u.e, KINDS.index(u.kind), u.word, u.golden, sorted(u.allowed), RULES.index(u.rule), u.char] for u in r.units]
            rows.append([r.phonemes, spans, units, len(words), words])
        except Exception as e:  # آية ما اتحسبتش: نكمّل ونسجّلها
            errors.append(f"{s}:{a} {type(e).__name__}: {e}")
            rows.append(None)
        n_ayat += 1
    with open(f"{OUT}/ref/hafs/{s}.json", "w", encoding="utf-8") as f:
        json.dump(rows, f, ensure_ascii=False, separators=(',', ':'))
print(f"الآيات: {n_ayat} — أخطاء: {len(errors)} — {time.time() - t0:.0f} ث")
for e in errors[:50]:
    print("خطأ", e)
with open(f"{OUT}/ref/meta.json", "w", encoding="utf-8") as f:
    json.dump({"kinds": KINDS, "rules": RULES, "madd": {k: [sorted(v[0]), v[1]] for k, v in imam.MADD.items()},
               "phonemes": json.load(open(os.path.join(MODEL, 'config.json')))['phonemes'], "errors": errors}, f, ensure_ascii=False)

# عينات اختبار
os.makedirs(f"{OUT}/vectors", exist_ok=True)
fe = FeatureExtractor(feature_size=80)
LEAD = int(16000 * 0.4)
for name in sorted(os.listdir(CLIPS)):
    if not name.endswith('.mp3'):
        continue
    base = name[:-4]
    s, a = int(base.split('-')[0]), int(base.split('-')[1])
    wav = f"{OUT}/vectors/{base}.wav"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", os.path.join(CLIPS, name), "-ar", "16000", "-ac", "1", "-t", "30", wav], check=True)
    with wave.open(wav) as f:
        x = np.frombuffer(f.readframes(f.getnframes()), '<i2').astype(np.float32) / 32768
    padded = np.concatenate([np.zeros(LEAD, np.float32), x, np.zeros(LEAD, np.float32)])
    mel = fe(padded, padding=0)
    mel = mel[:, : min(3000, mel.shape[1] // 2 * 2)].astype(np.float32)
    mel.tofile(f"{OUT}/vectors/{base}.mel.f32")
    heard, probs, times = hear(x, riwaya='hafs')
    words = Aya(s, a).get().uthmani.split(' ')
    ref_full = imam.expected(words)
    res = imam.listen(ref_full, heard, heard_probs=probs, heard_times=times, min_prob=0.3, min_prob_jali=0.7, langs=('ar',))
    json.dump({"s": s, "a": a, "mel_shape": list(mel.shape), "heard": heard, "probs": probs, "times": times,
               "ref": ref_full.phonemes,
               "listen": [{"word": w["word"], "ok": w["ok"], "notes": [{"rule": n["rule"], "severity": n["severity"], "msg": n["msg"]["ar"]} for n in w["notes"]],
                           "madd": [{"rule": m["rule"], "heard": m["heard"]} for m in w["madd"]]} for w in res]},
              open(f"{OUT}/vectors/{base}.json", "w", encoding="utf-8"), ensure_ascii=False)
    print("عينة", base, heard[:60])

# 3) حالات اختبار للمحرك: أخطاء صناعية على النطق المرجعي (حركة، حرف، حذف، زيادة، مد) + opcodes بتاع Levenshtein
import random  # noqa: E402
import Levenshtein  # noqa: E402
rnd = random.Random(7)
PH = json.load(open(os.path.join(MODEL, 'config.json')))['phonemes']
LETTERS = [p for p in PH if p not in 'َُِاۦۥ' and len(p) == 1]
cases, ops = [], []


def mutate(p):
    kind = rnd.choice(['vowel', 'letter', 'drop', 'insert', 'madd_short', 'madd_long', 'none', 'multi'])
    s = list(p)
    def one(k):
        i = rnd.randrange(len(s))
        if k == 'vowel':
            idx = [j for j, c in enumerate(s) if c in 'َُِ']
            if idx: j = rnd.choice(idx); s[j] = rnd.choice([v for v in 'َُِ' if v != s[j]])
        elif k == 'letter':
            idx = [j for j, c in enumerate(s) if c in LETTERS]
            if idx: j = rnd.choice(idx); s[j] = rnd.choice([c for c in LETTERS if c != s[j]])
        elif k == 'drop': del s[i]
        elif k == 'insert': s.insert(i, rnd.choice(LETTERS + list('َُِ')))
        elif k in ('madd_short', 'madd_long'):
            idx = [j for j, c in enumerate(s) if c in 'اۦۥ']
            if idx:
                j = rnd.choice(idx)
                if k == 'madd_short': del s[j]
                else: s.insert(j, s[j]); s.insert(j, s[j])
    if kind == 'multi':
        for _ in range(3): one(rnd.choice(['vowel', 'letter', 'drop', 'insert', 'madd_short', 'madd_long']))
    elif kind != 'none':
        one(kind)
    return kind, ''.join(s)


for _ in range(1500):
    s = rnd.randint(1, 114); n = Aya(s, 1).get().num_ayat_in_sura; a = rnd.randint(1, n)
    words = Aya(s, a).get().uthmani.split(' ')
    if len(words) > 40: continue
    r = imam.expected(words)
    kind, heard = mutate(r.phonemes)
    ops.append([r.phonemes, heard, [list(o) for o in Levenshtein.opcodes(r.phonemes, heard)]])
    if len(cases) < 700:
        res = imam.listen(r, heard, langs=('ar',))
        cases.append({"s": s, "a": a, "kind": kind, "heard": heard,
                      "out": [{"ok": w["ok"], "notes": [[x["rule"], x["severity"], x["msg"]["ar"]] for x in w["notes"]], "madd": [[m["rule"], m["heard"]] for m in w["madd"]]} for w in res]})
json.dump(ops, open(f"{OUT}/vectors/opcodes.json", "w", encoding="utf-8"), ensure_ascii=False)
json.dump(cases, open(f"{OUT}/vectors/listen.json", "w", encoding="utf-8"), ensure_ascii=False)
print("حالات المحرك:", len(cases), "opcodes:", len(ops))
