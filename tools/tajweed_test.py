#!/usr/bin/env python3
"""تالين — تجربة نموذج التشكيل والتجويد (HisnLabs Tajweed v2) على تسجيلات.

الاستعمال: python tools/tajweed_test.py <مجلد النموذج> <مجلد التسجيلات> <ملف التقرير>
اسم كل تسجيل: سورة-آية-وصف.امتداد  (مثال: 1-2-sahih.m4a أو 112-1-ghalat-tashkeel.ogg)
"""
import json
import os
import re
import subprocess
import sys
import time
import wave

import numpy as np

MODEL, AUDIO, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
sys.path.insert(0, MODEL)
os.chdir(MODEL)  # inference.py بيقرا config.json والنموذج من مجلده

from inference import hear  # noqa: E402
import imam  # noqa: E402
from quran_transcript import Aya  # noqa: E402

EXT = (".wav", ".mp3", ".m4a", ".ogg", ".opus", ".aac", ".amr", ".3gp", ".webm", ".flac")


def msg(m):
    if isinstance(m, dict):
        return m.get("ar") or m.get("en") or next(iter(m.values()), "")
    return str(m)


def load(path):
    wav = path + ".16k.wav"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", path, "-ar", "16000", "-ac", "1", "-t", "30", wav], check=True)
    with wave.open(wav) as f:
        a = np.frombuffer(f.readframes(f.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    os.remove(wav)
    return a


rows, md = [], ["# تجربة نموذج التشكيل والتجويد\n"]
files = sorted(f for f in os.listdir(AUDIO) if f.lower().endswith(EXT))
for name in files:
    m = re.match(r"^(\d{1,3})-(\d{1,3})(?:-(.*))?\.\w+$", name)
    if not m:
        md.append(f"- ⚠️ `{name}`: الاسم لازم يبدأ بـ سورة-آية\n")
        continue
    s, a, label = int(m.group(1)), int(m.group(2)), (m.group(3) or "")
    try:
        audio = load(os.path.join(AUDIO, name))
        t0 = time.time()
        heard, probs, times = hear(audio, riwaya="hafs")
        words = Aya(s, a).get().uthmani.split(" ")
        ref = imam.recited(words, heard, riwaya="hafs")
        res = list(imam.listen(ref, heard, heard_probs=probs, heard_times=times, min_prob=0.3, min_prob_jali=0.7, langs=("ar",)))
        ms = int((time.time() - t0) * 1000)
    except Exception as e:  # نكمّل باقي الملفات
        md.append(f"- ❌ `{name}`: {type(e).__name__}: {e}\n")
        continue
    bad = [w for w in res if not w.get("ok")]
    md.append(f"\n## {name} — سورة {s} آية {a} — {len(audio) / 16000:.1f} ث — {ms} ms\n")
    md.append(f"الكلمات: {len(res)} — عليها ملاحظات: {len(bad)}\n")
    for w in res:
        notes = [msg(n.get("msg")) for n in w.get("notes", [])] + [f"{msg(x.get('name'))}: {x.get('heard')}" for x in w.get("madd", []) if not x.get("ok", True)]
        md.append(f"- {'✅' if w.get('ok') else '❌'} {w.get('word')}" + (f" — {'؛ '.join(notes)}" if notes else "") + "\n")
    rows.append({"file": name, "s": s, "a": a, "label": label, "words": len(res), "flagged": len(bad), "ms": ms,
                 "detail": [{"word": w.get("word"), "ok": bool(w.get("ok")), "notes": [msg(n.get("msg")) for n in w.get("notes", [])]} for w in res]})

tot = sum(r["words"] for r in rows)
pro = [r for r in rows if r["label"].startswith("pro")]
ptot, pbad = sum(r["words"] for r in pro), sum(r["flagged"] for r in pro)
summary = f"\n# الملخص\nالملفات: {len(rows)} — الكلمات: {tot}\n"
if ptot:
    summary += f"قرّاء محترفين (قراءة صحيحة): {pbad} من {ptot} كلمة عليها ملاحظة غلط ({100 * pbad / ptot:.1f}٪)\n"
md.insert(1, summary)
with open(OUT, "w", encoding="utf-8") as f:
    f.write("".join(md))
with open(OUT.replace(".md", ".json"), "w", encoding="utf-8") as f:
    json.dump(rows, f, ensure_ascii=False, indent=1)
print("".join(md))
