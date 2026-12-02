'use strict';
/* تالين — تطبيق الطالب (المرحلة الأولى): التسميع من الحفظ مع التصحيح المكتوب والاهتزاز والصوت،
   بثماني روايات، والتلقين، و«اختبرني»، والمراجعة المتباعدة، وسجل الإتقان. */
(function () {
  const $m = document.getElementById('main');
  const byId = (id) => document.getElementById(id);
  const P = (window.Capacitor && window.Capacitor.Plugins) || {};
  const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const ar = (n) => String(n).replace(/[0-9]/g, (d) => AR[d]);
  const errN = (n) => (n === 1 ? 'خطأ واحد' : n === 2 ? 'خطآن' : n <= 10 ? `${ar(n)} أخطاء` : `${ar(n)} خطأ`);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const live = (t) => { const el = byId('live'); el.textContent = ''; setTimeout(() => { el.textContent = t; }, 30); };
  const alertMsg = (t) => { const el = byId('alert'); el.textContent = ''; setTimeout(() => { el.textContent = t; }, 30); };
  const E = window.TEngine;

  // ------------------------------------------------------------------ الحفظ
  const KEY = 'taleen.v1';
  const DEF = { riwaya: 'hafs', level: 'mid', voice: 'tts', vibrate: true, rate: 1, hintSec: 7, showText: false, reciter: 'Husary_128kbps', lang: 'ar-SA', typeMode: !NATIVE, surah: 1, from: 1, to: 7, mode: 'tasmee', auto: false, engine: 'local' };
  let DB = { settings: { ...DEF }, history: [], ayah: {}, streak: { last: '', days: 0 }, acct: null };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s) DB = { ...DB, ...s, settings: { ...DEF, ...(s.settings || {}) } }; } catch { /* جديد */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(DB)); } catch { /* ممتلئ */ } };
  const ST = () => DB.settings;

  // ------------------------------------------------------------------ البيانات
  const RW = { hafs: 'حفص عن عاصم', shouba: 'شعبة عن عاصم', qaloon: 'قالون عن نافع', warsh: 'ورش عن نافع', bazzi: 'البزي عن ابن كثير', qumbul: 'قنبل عن ابن كثير', doori: 'الدوري عن أبي عمرو', soosi: 'السوسي عن أبي عمرو' };
  const cache = {};
  async function json(p) { if (!cache[p]) cache[p] = fetch(p).then((r) => r.json()); return cache[p]; }
  let META = null, HAFS = null, INDEX = null, VAR = null, HAFSP = null;
  async function boot() {
    META = await json('data/meta.json');
    HAFSP = json('data/hafs.json').then((h) => { HAFS = h; return h; });
    HAFSP.catch(() => {});
    setTimeout(async () => { await HAFSP;
      const all = [];
      for (let s = 1; s <= 114; s++) HAFS[s].forEach((x, i) => x[1].split(/\s+/).forEach((w) => all.push({ s, a: i + 1, n: E.norm(w) })));
      INDEX = E.buildIndex(all); VAR = await json('data/variants.json');
    }, 50);
  }
  const sname = (s) => (META.surahs[s - 1] || {}).name || '';
  async function ayahsOf(r, s) {
    if (r === 'hafs') { if (!HAFS) await HAFSP; return HAFS[s].map((x) => ({ u: x[0], m: x[1] })); }
    const d = await json(`data/${r}.json`); return (d[s] || []).map((t) => ({ u: t, m: t }));
  }
  async function wordsFor(r, s, a1, a2) {
    const A = await ayahsOf(r, s); const out = [];
    for (let a = a1; a <= Math.min(a2, A.length); a++) A[a - 1].m.split(/\s+/).filter(Boolean).forEach((w, k) => { const n = E.norm(w); if (n) out.push({ s, a, k, w, n }); });
    return out;
  }

  // ------------------------------------------------------------------ الأيقونات
  const IC = {
    home: 'M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
    mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3M8 21h8',
    review: 'M20 11a8 8 0 0 0-14.5-4.5M4 4v3h3M4 13a8 8 0 0 0 14.5 4.5M20 20v-3h-3',
    chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
    settings: 'M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6zM4 12h2M18 12h2M12 4v2M12 18v2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4',
    stop: 'M7 7h10v10H7z',
  };
  const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${IC[k]}"/></svg>`;

  // ------------------------------------------------------------------ التنقل
  const NAV = [['home', 'الرئيسية', 'home'], ['recite', 'سمّعني', 'mic'], ['review', 'المراجعة', 'review'], ['progress', 'سجلّي', 'chart'], ['settings', 'الإعدادات', 'settings']];
  const V = {};
  let view = 'home';
  async function go(v, focus) {
    if (UPD.forced) { forcedScreen(); return; }
    if (view === 'recite' && v !== 'recite' && R.active) await stopReciting(true);
    view = v;
    document.querySelectorAll('#bnav button').forEach((b) => b.setAttribute('aria-current', b.dataset.v === v ? 'page' : 'false'));
    await V[v]();
    const h = focus ? byId(focus) : $m.querySelector('h2');
    if (h) { h.tabIndex = -1; h.focus(); }
    window.scrollTo(0, 0);
  }
  function buildNav() {
    byId('bnav').innerHTML = NAV.map(([v, l, i]) => `<button type="button" data-v="${v}" aria-current="false">${icon(i)}<span>${l}</span></button>`).join('');
    byId('bnav').addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) go(b.dataset.v); });
  }

  // ------------------------------------------------------------------ الإحصاء والمراجعة المتباعدة
  const DAY = 864e5;
  // التاريخ بتوقيت الهاتف لا بتوقيت جرينتش، حتى لا يبدأ اليوم الجديد الساعة الثانية فجرًا
  const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const today = () => ymd(new Date());
  function touchStreak() {
    const t = today(); const k = DB.streak;
    if (k.last === t) return;
    const yd = new Date(); yd.setDate(yd.getDate() - 1); const y = ymd(yd);
    k.days = k.last === y ? k.days + 1 : 1; k.last = t;
  }
  function recordAyah(s, a, hadError) {
    const k = `${s}:${a}`; const x = DB.ayah[k] || { ok: 0, e: 0, iv: 0, next: 0, last: 0 };
    if (hadError) { x.e++; x.iv = 1; } else { x.ok++; x.iv = x.iv ? Math.min(120, Math.round(x.iv * 2.3)) : 2; }
    x.last = Date.now(); x.next = Date.now() + x.iv * DAY; DB.ayah[k] = x;
  }
  function dueList() {
    const now = Date.now();
    return Object.entries(DB.ayah).filter(([, x]) => x.next <= now).map(([k, x]) => { const [s, a] = k.split(':').map(Number); return { s, a, x }; }).sort((p, q) => p.s - q.s || p.a - q.a);
  }
  function weakList(n) {
    return Object.entries(DB.ayah).filter(([, x]) => x.e > 0).map(([k, x]) => { const [s, a] = k.split(':').map(Number); return { s, a, x, r: x.e / (x.e + x.ok) }; })
      .sort((p, q) => q.r - p.r || q.x.e - p.x.e).slice(0, n || 20);
  }
  function mastery(s) {
    const tot = META.surahs[s - 1].ayahs; let good = 0, seen = 0;
    for (let a = 1; a <= tot; a++) { const x = DB.ayah[`${s}:${a}`]; if (x) { seen++; if (x.ok > 0 && (x.e === 0 || x.ok >= x.e * 2)) good++; } }
    return { tot, seen, good, pct: Math.round(100 * good / tot) };
  }

  // ------------------------------------------------------------------ الصوت: النطق، وتلاوة القارئ، والاهتزاز
  let speaking = false;
  // 2.5.1: أي صوت شغال يتقفل فورًا عند «إيقاف»، وأي انتظار ليه حد أقصى عشان التطبيق ما يعلقش
  const SND = { audio: null, wake: null };
  const waitMax = (pr, ms) => Promise.race([Promise.resolve(pr).catch(() => {}), new Promise((r) => setTimeout(r, ms))]);
  function stopSound() {
    try { if (SND.audio) SND.audio.pause(); } catch { /* */ }
    try { if (P.TextToSpeech) P.TextToSpeech.stop(); } catch { /* */ }
    try { if (window.speechSynthesis) speechSynthesis.cancel(); } catch { /* */ }
    if (SND.wake) { const w = SND.wake; SND.wake = null; w(); }
    speaking = false;
  }
  async function say(text) {
    if (ST().voice === 'off' || !text) return;
    speaking = true;
    const cancel = new Promise((r) => { SND.wake = r; });
    try {
      const max = Math.max(4000, String(text).length * 260 / (+ST().rate || 1));
      if (P.TextToSpeech) await Promise.race([waitMax(P.TextToSpeech.speak({ text, lang: 'ar-SA', rate: +ST().rate || 1, pitch: 1, volume: 1, category: 'playback' }), max), cancel]);
      else if (window.speechSynthesis) await Promise.race([new Promise((res) => { const u = new SpeechSynthesisUtterance(text); u.lang = 'ar-SA'; u.rate = +ST().rate || 1; u.onend = res; u.onerror = res; speechSynthesis.speak(u); setTimeout(res, max); }), cancel]);
    } catch { /* لا صوت */ }
    SND.wake = null; speaking = false;
  }
  const nWords = (n) => (n === 1 ? 'كلمة واحدة' : n === 2 ? 'كلمتان' : n >= 3 && n <= 10 ? `${ar(n)} كلمات` : `${ar(n)} كلمة`);
  const pad3 = (n) => String(n).padStart(3, '0');
  const RREC = { qaloon: [270, 'mahmoud-husary/r5'], warsh: [120, 'mahmoud-husary/r3'], bazzi: [296, 'okasha-kameny/r2'], doori: [269, 'mahmoud-husary/r4'], soosi: [65, 'abdulrasheed-sufi/r2'], shouba: [305, 'ali-hudhaifi/r3'] };
  async function timings(id, s) {
    const k = `taleen.t.${id}.${s}`;
    try { const c = localStorage.getItem(k); if (c) return JSON.parse(c); } catch { /* */ }
    const r = await fetch(`https://mp3quran.net/api/v3/ayat_timing?surah=${s}&read=${id}`); const t = await r.json();
    const out = (Array.isArray(t) ? t : []).map((x) => [+x.ayah, +x.start_time, +x.end_time]);
    try { localStorage.setItem(k, JSON.stringify(out)); } catch { /* */ }
    return out;
  }
  function playUrl(src, from, to) {
    return new Promise((res) => {
      const au = new Audio(src); let done = false; const end = () => { if (!done) { done = true; au.pause(); if (SND.audio === au) SND.audio = null; if (SND.wake === end) SND.wake = null; res(); } };
      SND.audio = au; SND.wake = end;
      au.addEventListener('loadedmetadata', () => { if (from) au.currentTime = from; au.play().catch(end); }, { once: true });
      au.addEventListener('timeupdate', () => { if (to && au.currentTime >= to) end(); });
      au.addEventListener('ended', end); au.addEventListener('error', end);
      setTimeout(end, 60000);
    });
  }
  async function playAyah(r, s, a) {
    speaking = true;
    try {
      if (r === 'hafs') await playUrl(`https://everyayah.com/data/${ST().reciter}/${pad3(s)}${pad3(a)}.mp3`);
      else if (RREC[r]) {
        const T = await timings(RREC[r][0], s); const x = T.find((t) => t[0] === a);
        if (x) await playUrl(`https://cdn.mp3quran.net/audio/${RREC[r][1]}/${pad3(s)}.mp3`, x[1] / 1000, x[2] / 1000);
        else await say(ayahText(s, a));
      } else await say(ayahText(s, a));
    } catch { await say(ayahText(s, a)); }
    speaking = false;
  }
  async function playWord(wd) {
    // تلاوة الكلمة منفردة (رواية حفص) من ملفات quran.com، وإن تعذّر فبالنطق
    if (ST().riwaya === 'hafs' && wd && HAFS) {
      const u = HAFS[wd.s][wd.a - 1][0].split(/\s+/).filter((x) => E.norm(x));
      const m = HAFS[wd.s][wd.a - 1][1].split(/\s+/).filter(Boolean);
      if (u.length === m.length) { speaking = true; await playUrl(`https://audio.qurancdn.com/wbw/${pad3(wd.s)}_${pad3(wd.a)}_${pad3(wd.k + 1)}.mp3`); speaking = false; return; }
    }
    await say(wd ? wd.w : '');
  }
  const VIB = { sub: [90], miss: [90, 90, 90], jump: [350], similar: [60, 60, 60, 60, 220], variant: [160, 80, 160], add: [40], unclear: [220, 120, 220], done: [100, 60, 100, 60, 300], located: [40, 40, 40] };
  // على الهاتف نستعمل إضافة الاهتزاز في التطبيق (واجهة المتصفح لا تعمل داخل أندرويد)، ونعيد النمط نبضةً نبضة
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let vibSeq = 0;
  async function vibrate(t) {
    if (!ST().vibrate || !VIB[t]) return;
    const pat = VIB[t]; const my = ++vibSeq;
    try {
      if (NATIVE && P.Haptics) {
        for (let i = 0; i < pat.length; i += 2) {
          if (my !== vibSeq) return; // نمط أحدث بدأ
          await P.Haptics.vibrate({ duration: pat[i] });
          await sleep(pat[i] + (pat[i + 1] || 0));
        }
      } else if (navigator.vibrate) navigator.vibrate(pat);
    } catch { /* لا اهتزاز */ }
  }

  // ------------------------------------------------------------------ جلسة التسميع
  const R = { active: false, sess: null, words: [], seg: { text: '', done: 0 }, startT: 0, lastProgress: 0, hint: 0, log: [], restartT: null, hintT: null, cfg: null, typed: '' };
  let curAyahText = {};
  function ayahText(s, a) { return (curAyahText[`${s}:${a}`] || {}).m || ''; }
  const wordAt = (i) => R.words[i];
  function describe(ev) {
    const W = R.words; const w = W[ev.i];
    const where = w ? `الآية ${ar(w.a)}` : '';
    switch (ev.type) {
      case 'sub': return { cls: '', k: 'إبدال', html: `قلتَ «${esc(ev.said)}»، والصواب: <span class="w">${esc(w.w)}</span> — ${where}`, speak: `خطأ. الصواب: ${w.w}` };
      case 'miss': return { cls: '', k: 'نقص', html: `نسيتَ كلمة: <span class="w">${esc(w.w)}</span> — ${where}`, speak: `نسيت: ${w.w}` };
      case 'add': return { cls: 'warn', k: 'زيادة', html: `زدتَ «${esc(ev.said)}» — ${where}`, speak: `زيادة: ${ev.said}` };
      case 'jump': { const a1 = W[ev.from].a, a2 = W[ev.to].a; return { cls: '', k: 'قفز', html: a2 > a1 ? `قفزتَ من الآية ${ar(a1)} إلى الآية ${ar(a2)}${a2 - a1 > 1 ? `، ففاتتك ${a2 - a1 === 2 ? 'الآية ' + ar(a1 + 1) : 'الآيات من ' + ar(a1 + 1) + ' إلى ' + ar(a2 - 1)}` : '، وفاتك آخر الآية ' + ar(a1)}` : `رجعتَ إلى الآية ${ar(a2)}`, speak: a2 > a1 ? `قفزت. ${a2 - a1 > 1 ? 'فاتتك الآية ' + (a1 + 1) : 'فاتك آخر الآية'}` : 'رجعت' }; }
      case 'similar': return { cls: 'warn', k: 'متشابه', html: `انتقلتَ إلى آية متشابهة من سورة ${esc(sname(ev.at.s))} الآية ${ar(ev.at.a)}. أنت في ${esc(sname(w ? w.s : ev.at.s))} ${where}`, speak: `انتبه. هذه من سورة ${sname(ev.at.s)}، الآية ${ev.at.a}. أنت في ${where}` };
      case 'variant': return { cls: 'warn', k: 'رواية أخرى', html: `قرأتَ «${esc(ev.said)}» كرواية ${esc(RW[ev.r] || ev.r)}، وأنت تسمّع برواية ${esc(RW[ST().riwaya])}: <span class="w">${esc(w.w)}</span>`, speak: `هذه قراءة ${(RW[ev.r] || '').split(' عن ')[0]}. وأنت تسمّع برواية ${RW[ST().riwaya].split(' عن ')[0]}` };
      case 'unclear': { const nx = W.slice(ev.i, ev.i + 3).map((x) => x.w).join(' '); return { cls: 'warn', k: 'لم أتبيّن', html: `لم أتبيّن ما قرأت. أكمل من: <span class="w">${esc(nx)}</span>`, speak: `لم أتبين. أكمل من: ${nx}` }; }
      case 'located': return { cls: 'info', k: 'بدأتَ من', html: `سورة ${esc(sname(w.s))}، الآية ${ar(w.a)}`, speak: '' };
      default: return null;
    }
  }
  async function handleEvents(evs) {
    for (const ev of evs) {
      if (ev.type === 'ok') { R.lastProgress = Date.now(); R.hint = 0; updatePos(); continue; }
      if (ev.type === 'done') { vibrate('done'); await finish(); return; }
      const d = describe(ev); if (!d) continue;
      R.log.push({ ev, d });
      const li = document.createElement('li'); li.className = d.cls; li.innerHTML = `<span class="k">${d.k}:</span> ${d.html}`;
      const log = byId('rlog'); if (log) log.prepend(li);
      vibrate(ev.type); live(`${d.k}. ${li.textContent.replace(/^[^:]+:\s*/, '')}`);
      if (d.speak && ST().voice !== 'off' && R.active && !R.stopping) {
        await pauseListen();
        if (ST().voice === 'word' && (ev.type === 'sub' || ev.type === 'miss')) { await say(ev.type === 'sub' ? 'خطأ' : 'نسيت'); await playWord(wordAt(ev.i)); }
        else if (ST().voice === 'ayah' && (ev.type === 'sub' || ev.type === 'miss')) { await say(ev.type === 'sub' ? 'خطأ، استمع' : 'نسيت، استمع'); const w = wordAt(ev.i); await playAyah(ST().riwaya, w.s, w.a); }
        else await say(d.speak);
        resumeListen();
      }
      if (ev.type === 'located') updatePos();
    }
  }
  function updatePos() {
    const el = byId('rpos'); if (!el || !R.sess) return;
    const p = Math.min(R.sess.p, R.words.length - 1); const w = R.words[p];
    if (!R.sess.started) { el.textContent = 'ابدأ القراءة من أي موضع في السورة'; return; }
    el.textContent = `سورة ${sname(w.s)} — الآية ${ar(w.a)}`;
    const pr = byId('rprog'); if (pr) pr.style.width = `${Math.round(100 * R.sess.p / R.words.length)}%`;
    const at = byId('rayah'); if (at && ST().showText) at.textContent = (curAyahText[`${w.s}:${w.a}`] || {}).u || '';
  }

  // التعرف على الكلام: نعيد التشغيل كلما توقف، ونأخذ الكلمات المؤكدة فقط
  const SR = P.SpeechRecognition;
  let listening = false, srReady = false;
  async function initSR() {
    if (!SR || srReady) return !!SR;
    try {
      const av = await SR.available(); if (!av.available) { alertMsg('التعرف على الكلام غير متاح في هذا الهاتف. ثبّت تطبيق «جوجل» أو فعّل الإدخال الصوتي.'); return false; }
      const p = await SR.requestPermissions(); if (p.speechRecognition && p.speechRecognition !== 'granted') { alertMsg('لم يُسمح باستعمال الميكروفون. اسمح به من إعدادات الهاتف.'); return false; }
      SR.addListener('partialResults', (d) => onText((d.matches || [])[0] || '', false));
      SR.addListener('listeningState', (d) => { if (d.status === 'started') R.srFails = 0; if (d.status === 'stopped') { listening = false; clearTimeout(R.restartT); if (!R.active) return; R.restartT = setTimeout(() => { if (!R.active) return; onText(R.seg.text, true); beginListen(); }, 650); } });
      srReady = true; return true;
    } catch (e) { alertMsg('تعذّر تشغيل الميكروفون: ' + e.message); return false; }
  }
  function beginListen() {
    if (!R.active || speaking || listening || !SR) return;
    R.seg = { text: '', done: 0 }; listening = true;
    SR.start({ language: ST().lang || 'ar-SA', maxResults: 1, partialResults: true, popup: false }).catch(() => {
      listening = false; R.srFails = (R.srFails || 0) + 1;
      if (R.srFails >= 6) { alertMsg('تعذّر تشغيل التعرف على الكلام. تأكد من اتصال الإنترنت ومن تطبيق «جوجل» في الهاتف، ثم حاول مرة أخرى.'); stopReciting(true); return; }
      if (R.active && !speaking) setTimeout(beginListen, 400 * R.srFails);
    });
  }
  async function pauseListen() { clearTimeout(R.restartT); if (SR && listening) { if (R.active) onText(R.seg.text, true); listening = false; await waitMax(SR.stop(), 1500); } clearTimeout(R.restartT); }
  function resumeListen() { R.lastProgress = Date.now(); if (R.active) setTimeout(beginListen, 250); }
  function onText(text, final) {
    if (!R.active) return;
    R.seg.text = text || R.seg.text;
    const words = (R.seg.text || '').split(/\s+/).filter(Boolean);
    const upto = final ? words.length : Math.max(0, words.length - 1);
    const evs = [];
    for (let i = R.seg.done; i < upto; i++) evs.push(...R.sess.feedWord(words[i]));
    R.seg.done = Math.max(R.seg.done, upto);
    if (final) { evs.push(...R.sess.flush()); R.seg = { text: '', done: 0 }; }
    if (evs.length) handleEvents(evs);
  }
  // التلقين عند التوقف
  function hintTick() {
    if (R.local) return;
    if (!R.active || speaking || !R.sess || !R.sess.started || !+ST().hintSec) return;
    if (Date.now() - R.lastProgress < ST().hintSec * 1000) return;
    R.lastProgress = Date.now(); R.hint++;
    const p = R.sess.p; const W = R.words; if (!W[p]) return;
    (async () => {
      await pauseListen();
      if (R.hint === 1) { live('تلقين: الكلمة التالية'); await say(W[p].w); }
      else if (R.hint === 2) { const t = W.slice(p, p + 4).map((x) => x.w).join(' '); live('تلقين: ' + t); await say(t); }
      else { live('أستمع معك إلى الآية'); await playAyah(ST().riwaya, W[p].s, W[p].a); R.hint = 0; }
      if (R.active) resumeListen();
    })();
  }

  // ------------------------------------------------------------------ 2.6.0: المصحّح على الهاتف (يسمع التشكيل والمدود، بلا إنترنت ولا جوجل)
  const TJ = window.TaleenTajweed, HR = window.TaleenHear, TJBASE = 'tj/';
  let ortP = null, tjBroken = '';
  const tjRows = {};
  function loadOrt() {
    if (window.ort) return Promise.resolve();
    if (!ortP) ortP = new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = TJBASE + 'ort/ort.wasm.min.js'; sc.onload = res; sc.onerror = () => { ortP = null; rej(new Error('ملفات المصحّح غير موجودة')); }; document.head.appendChild(sc); });
    return ortP;
  }
  async function prepLocal() { await loadOrt(); await HR.loadModel(TJBASE); }
  const tjRef = async (s) => (tjRows[s] = tjRows[s] || await json(`${TJBASE}ref/${s}.json`));
  function useLocal(c) {
    return c.engine !== 'google' && !tjBroken && c.riwaya === 'hafs' && !c.typeMode && !(c.auto && c.mode === 'tasmee')
      && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && !!TJ && !!HR;
  }
  async function startLocal(c, s, from, to, pre) {
    const rows = await tjRef(s);
    const refs = []; for (let a = from; a <= to; a++) refs.push(TJ.makeRef(rows[a - 1]));
    const ref = TJ.joinRefs(refs);
    R.local = { s, from, ref, free: !!(pre && !pre.full), heard: '', probs: [], times: [0], pauses: [], seen: new Set(), last: -1, res: [], loc: null, busy: Promise.resolve(), t0: Date.now() };
    R.sess = null; R.words = [];
    R.cfg = { riwaya: c.riwaya, s, from, to, mode: c.mode, assignment: R.nextAssignment || null, engine: 'local' }; R.nextAssignment = null;
    R.log = []; R.preLast = -1; R.stopping = false; R.active = true; R.startT = Date.now(); R.lastProgress = Date.now(); R.hint = 0;
    byId('rlog').innerHTML = ''; byId('mic').setAttribute('aria-pressed', 'true'); byId('mic').querySelector('span').textContent = 'إيقاف';
    const pos = byId('rpos');
    if (!HR.model.sess) { if (pos) pos.textContent = 'جارٍ تجهيز المصحّح…'; live('جارٍ تجهيز المصحّح'); }
    try { await prepLocal(); } catch (e) {
      tjBroken = e.message || 'خطأ'; R.active = false; R.local = null; resetMic();
      alertMsg(`تعذّر تشغيل المصحّح على الهاتف (${tjBroken})، فسأستعمل خدمة جوجل.`); return startReciting();
    }
    if (!R.active) return;
    if (pre) {
      if (pre.full) { live(`استمع إلى الآية ${ar(pre.a)} ثم اقرأ ما بعدها`); await playAyah(c.riwaya, s, pre.a); }
      else { live('أكمل الآية'); await say(pre.words.join(' ')); }
      if (!R.active) return;
    }
    try {
      R.mic = await HR.startMic({ keep: true, pause: 0.7, onChunk: (x) => { const L = R.local; if (L) L.busy = L.busy.then(() => localChunk(x)).catch((e) => console.error(e)); }, onLevel: (rms, sp) => { const pr = byId('rprog'); if (pr && R.local && !R.local.loc) pr.style.width = `${Math.min(100, Math.round(rms * 600))}%`; if (sp) R.lastProgress = Date.now(); } });
    } catch (e) {
      R.active = false; R.local = null; resetMic();
      alertMsg(e && e.name === 'NotAllowedError' ? 'لم يُسمح باستعمال الميكروفون. اسمح به من إعدادات الهاتف.' : 'تعذّر تشغيل الميكروفون: ' + (e.message || e)); return;
    }
    if (pos) pos.textContent = pre && !pre.full ? 'أكمل الآية' : `ابدأ من الآية ${ar(from)}`;
    live(pre ? 'أنا أسمعك' : `أنا أسمعك. ابدأ من الآية ${ar(from)}`);
  }
  async function localChunk(x) {
    const L = R.local; if (!L) return;
    const out = await HR.hearChunk(x, 'hafs');
    if (R.local !== L || !out.heard) return;
    const t0 = (L.times[L.times.length - 1] || 0) + 0.3;
    if (L.heard.length) L.pauses.push(L.heard.length);
    L.heard += out.heard; L.probs.push(...out.probs);
    L.times.pop(); L.times.push(...out.times.map((t) => t + t0));
    localEval(false);
  }
  function localEval(final) {
    const L = R.local; if (!L || !L.heard) return null;
    const loc = TJ.locate(L.ref, L.heard, L.free); if (!loc) return null;
    const sub = TJ.sliceRef(L.ref, loc[0], loc[1]);
    let res = TJ.listen(sub, L.heard, { probs: L.probs, times: L.times, minProb: 0.3, minProbJali: 0.7 });
    res = TJ.dropPauseNotes(sub, L.heard, res, L.pauses, !final);
    L.loc = loc; L.sub = sub; L.res = res;
    const ayahOf = (k) => L.from + L.ref.ayah[loc[0] + k];
    // المواضع الجديدة بس
    res.forEach((w, k) => w.notes.forEach((n) => {
      const key = `${loc[0] + k}|${n.msg}`; if (L.seen.has(key)) return; L.seen.add(key);
      const d = { cls: n.severity === 'jali' ? '' : 'warn', k: n.severity === 'jali' ? 'خطأ' : 'تجويد', html: `«<span class="w">${esc(w.word)}</span>» الآية ${ar(ayahOf(k))}: ${esc(n.msg)}` };
      R.log.push({ ev: { type: 'tj', a: ayahOf(k) }, d, a: ayahOf(k), sev: n.severity });
      const li = document.createElement('li'); li.className = d.cls; li.innerHTML = `<span class="k">${d.k}:</span> ${d.html}`;
      const log = byId('rlog'); if (log) log.prepend(li);
      if (!final) { vibrate(n.severity === 'jali' ? 'sub' : 'variant'); live(`${d.k}. ${li.textContent.replace(/^[^:]+:\s*/, '')}`); }
    }));
    if (!final) {
      const el = byId('rpos'); const a = ayahOf(res.length - 1);
      if (el) el.textContent = `سورة ${sname(L.s)} — الآية ${ar(a)}`;
      const pr = byId('rprog'); if (pr) pr.style.width = `${Math.round(100 * (loc[1] + 1) / L.ref.words.length)}%`;
      const at = byId('rayah'); if (at && ST().showText) at.textContent = (curAyahText[`${L.s}:${a}`] || {}).u || '';
      if (loc[1] > L.last) { L.last = loc[1]; R.lastProgress = Date.now(); }
      // وصل لآخر الآيات: ننهي لوحدنا
      if (loc[1] === L.ref.words.length - 1 && R.active && !R.stopping) { vibrate('done'); setTimeout(() => stopReciting(false), 50); }
    }
    return res;
  }
  async function stopLocal(silent) {
    const L = R.local, mic = R.mic; R.mic = null;
    let audio = null;
    if (mic) { try { mic.stop(); audio = mic.audio(); } catch { /* */ } }
    if (!silent && L) { live('أراجع آخر ما قرأت…'); await waitMax(L.busy, 20000); }
    if (silent || !L) { R.local = null; return; }
    if (R.lastAudioUrl) { try { URL.revokeObjectURL(R.lastAudioUrl); } catch { /* */ } }
    R.lastAudioUrl = audio && audio.length > HR.SR ? URL.createObjectURL(HR.wav(audio)) : null;
    const res = localEval(true); R.local = null;
    if (!res || !res.length) { alertMsg('لم أسمع منك أي كلمة من الآيات، فلم يُسجَّل تسميع. اضغط «اسمعني» واقرأ بصوت واضح.'); return; }
    const sc = TJ.score(res, ST().level); const dur = Math.round((Date.now() - R.startT) / 1000);
    const ayahOf = (k) => L.from + L.ref.ayah[L.loc[0] + k];
    const a1 = ayahOf(0), a2 = ayahOf(res.length - 1);
    const errAyat = new Set(res.map((w, k) => (sc.bad(w) ? ayahOf(k) : 0)).filter(Boolean));
    for (let a = a1; a <= a2; a++) recordAyah(L.s, a, errAyat.has(a));
    touchStreak();
    const log = []; res.forEach((w, k) => w.notes.forEach((n) => log.push({ k: n.severity === 'jali' ? 'خطأ' : 'تجويد', h: `«<span class="w">${esc(w.word)}</span>» الآية ${ar(ayahOf(k))}: ${esc(n.msg)}`, cls: n.severity === 'jali' ? '' : 'warn', a: ayahOf(k) })));
    const rec = { t: Date.now(), r: 'hafs', s: L.s, a1, a2, mode: R.cfg.mode, pct: sc.pct, grade: sc.grade, errs: sc.errs, words: res.length, dur, log, engine: 'local' };
    rec.cid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; rec.assignment_id = R.cfg.assignment; rec.full = L.loc[1] === L.ref.words.length - 1 && L.loc[0] === 0;
    DB.history.unshift(rec); DB.history = DB.history.slice(0, 300);
    if (DB.acct) { DB.acct.pending = (DB.acct.pending || []).concat([rec]).slice(-200); }
    save(); if (DB.acct) sync(true);
    R.last = rec; resetMic();
    await go('report');
    say(`انتهى التسميع. ${sc.grade}. ${sc.errs ? 'عدد الأخطاء ' + sc.errs : 'بلا أخطاء'}`);
  }

  async function startReciting() {
    const c = ST(); const s = +c.surah;
    const A = await ayahsOf(c.riwaya, s); curAyahText = {};
    A.forEach((x, i) => { curAyahText[`${s}:${i + 1}`] = x; });
    let from = Math.max(1, Math.min(+c.from || 1, A.length)), to = Math.max(from, Math.min(+c.to || A.length, A.length));
    let pre = null;
    if (c.mode === 'test') {
      const a = from + Math.floor(Math.random() * (to - from + 1));
      pre = { a, words: A[a - 1].m.split(/\s+/).slice(0, 3) }; from = a; to = Math.min(A.length, a + 1);
    } else if (c.mode === 'next') {
      // نُسمعه آية ويقرأ التي بعدها، فلا بد أن تكون للآية المسموعة آية بعدها
      if (A.length < 2) { alertMsg('هذه السورة آية واحدة، فاختر «تسميع من حفظي»'); return; }
      const lo = Math.min(from, A.length - 1), hi = Math.max(lo, Math.min(to, A.length) - 1);
      const a = lo + Math.floor(Math.random() * (hi - lo + 1));
      pre = { a, full: true }; from = a + 1; to = Math.min(A.length, from + 1);
    }
    if (useLocal(c)) return startLocal(c, s, from, to, pre);
    R.words = await wordsFor(c.riwaya, s, c.auto && c.mode === 'tasmee' ? 1 : from, c.auto && c.mode === 'tasmee' ? A.length : to);
    const variants = (ss, aa) => (c.riwaya === 'hafs' && VAR && VAR[ss] && VAR[ss][aa] ? VAR[ss][aa].map(([r, w]) => ({ r, w, n: E.norm(w) })) : []);
    const locate = (k) => (INDEX ? INDEX.get(k) || [] : []);
    R.sess = new E.Session(R.words, { level: c.level, locate, variants, autoStart: c.auto && c.mode === 'tasmee' });
    R.cfg = { riwaya: c.riwaya, s, from, to, mode: c.mode, assignment: R.nextAssignment || null }; R.nextAssignment = null;
    R.log = []; R.preLast = -1; R.srFails = 0; R.stopping = false; R.active = true; R.startT = Date.now(); R.lastProgress = Date.now(); R.hint = 0;
    byId('rlog').innerHTML = ''; byId('mic').setAttribute('aria-pressed', 'true'); byId('mic').querySelector('span').textContent = 'إيقاف';
    updatePos();
    if (pre) {
      if (pre.full) { live(`استمع إلى الآية ${ar(pre.a)} ثم اقرأ ما بعدها`); await playAyah(c.riwaya, s, pre.a); }
      else {
        live('أكمل الآية'); await say(pre.words.join(' '));
        // الكلمات التي قالها التطبيق تُحسب مقروءة
        pre.words.forEach((w) => R.sess.feedWord(w)); R.preLast = R.sess.lastOk;
      }
    } else live(c.auto ? 'أنا أسمعك. ابدأ من أي آية في السورة' : `أنا أسمعك. ابدأ من الآية ${ar(from)}`);
    if (!R.active) return; // ضغط «إيقاف» أثناء الاستماع للآية
    clearInterval(R.hintT); R.hintT = setInterval(hintTick, 1000);
    if (NATIVE && SR) { if (!(await initSR())) { R.active = false; resetMic(); return; } beginListen(); }
  }
  function resetMic() { const m = byId('mic'); if (m) { m.setAttribute('aria-pressed', 'false'); m.querySelector('span').textContent = 'اسمعني'; } }
  async function stopReciting(silent) {
    if (!R.active || R.stopping) return;
    R.stopping = true;
    if (R.local) {
      clearInterval(R.hintT); stopSound(); R.active = false; resetMic(); if (!silent) live('توقّف الاستماع');
      try { await stopLocal(silent); } finally { R.stopping = false; }
      return;
    }
    // نوقف الصوت والتلقين فورًا، والزرار يرجع على طول
    clearInterval(R.hintT); stopSound();
    if (R.seg.text) onText(R.seg.text, true);
    R.active = false; resetMic(); live('توقّف الاستماع');
    try { clearTimeout(R.restartT); if (SR && listening) { listening = false; await waitMax(SR.stop(), 300); } } catch { /* */ }
    R.stopping = false;
    if (!silent) await finish();
  }
  async function finish() {
    if (R.active) { R.active = false; clearInterval(R.hintT); try { await pauseListen(); } catch { /* */ } }
    const S = R.sess;
    // 2.5.2: ما فيش نتيجة لو الطالب ما قرأش ولا كلمة بنفسه (الكلمات اللي التطبيق نطقها في «اختبرني» ما تتحسبش)
    if (!S || !S.started || S.lastOk <= (R.preLast ?? -1)) { resetMic(); alertMsg('لم أسمع منك أي كلمة من الآيات، فلم يُسجَّل تسميع. اضغط «اسمعني» واقرأ بصوت واضح.'); return; }
    const sc = S.score(); const dur = Math.round((Date.now() - R.startT) / 1000);
    const errAyat = new Set(R.log.filter((x) => !['located', 'add'].includes(x.ev.type)).map((x) => (R.words[x.ev.i] || R.words[x.ev.from] || {}).a).filter(Boolean));
    const a1 = R.words[S.startAt || 0].a, a2 = R.words[Math.max(0, S.lastOk)].a;
    for (let a = a1; a <= a2; a++) recordAyah(R.cfg.s, a, errAyat.has(a));
    touchStreak();
    const rec = { t: Date.now(), r: R.cfg.riwaya, s: R.cfg.s, a1, a2, mode: R.cfg.mode, pct: sc.pct, grade: sc.grade, errs: sc.errs, words: Math.max(1, S.lastOk - Math.max(R.preLast ?? -1, (S.startAt || 0) - 1)), dur, log: R.log.map((x) => ({ k: x.d.k, h: x.d.html, cls: x.d.cls, a: (R.words[x.ev.i] || R.words[x.ev.from] || {}).a || 0 })) };
    rec.cid = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`; rec.assignment_id = R.cfg.assignment; rec.full = !!S.done;
    DB.history.unshift(rec); DB.history = DB.history.slice(0, 300);
    if (DB.acct) { DB.acct.pending = (DB.acct.pending || []).concat([rec]).slice(-200); }
    save(); if (DB.acct) sync(true);
    R.last = rec; resetMic();
    await go('report');
    say(`انتهى التسميع. ${sc.grade}. ${sc.errs ? 'عدد الأخطاء ' + sc.errs : 'بلا أخطاء'}`);
  }

  // ------------------------------------------------------------------ حساب المؤسسة: الدخول والمزامنة والأوراد
  const apiUrl = (srv) => { let u = String(srv || '').trim().replace(/\s+/g, ''); if (!u) return ''; if (!/^https?:\/\//.test(u)) u = 'https://' + u; u = u.replace(/\/(api\.php.*|panel\/?.*)?$/, ''); return u + '/api.php'; };
  async function apiCall(r, data, srv, token) {
    const res = await fetch(`${apiUrl(srv)}?r=${r}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(data || {}) });
    let j; try { j = await res.json(); } catch { throw new Error('العنوان لا يرد كمنصة تالين. تأكد منه.'); }
    if (res.status === 401 && token && DB.acct) { DB.acct = null; save(); }
    if (!j.ok) throw new Error(j.error || 'خطأ');
    return j;
  }
  let syncing = false;
  async function sync(quiet) {
    const A = DB.acct; if (!A || syncing) return;
    syncing = true;
    try {
      const send = (A.pending || []).slice(0, 50).map((x) => ({ cid: x.cid, t: x.t, r: x.r, s: x.s, a1: x.a1, a2: x.a2, mode: x.mode, pct: x.pct, grade: x.grade, errs: x.errs, words: x.words, dur: x.dur, assignment_id: x.assignment_id, full: !!x.full, log: x.log }));
      const j = await apiCall('stu.sync', { sessions: send }, A.server, A.token);
      if (!DB.acct) return;
      A.pending = (A.pending || []).slice(send.length);
      A.assignments = j.assignments || []; A.active = j.active; A.reason = j.reason; A.badges = j.badges || []; A.rank = j.halaqa_rank || null; A.last = Date.now(); save();
      const msgs = (j.notices || []).map((n) => n.text);
      if (j.done && j.done.length) msgs.unshift('أحسنت! أُنجز الورد ووصل إلى محفّظك.');
      if (!j.active && send.length) msgs.unshift('لم يُرفع التسميع: ' + (j.reason || 'اشتراك المؤسسة غير فعّال'));
      if (msgs.length) { alertMsg(msgs.join('. ')); if (!quiet) say(msgs[0]); }
      else if (!quiet) live(send.length ? `رُفع ${ar(send.length)} تسميع إلى محفّظك` : 'تمت المزامنة');
    } catch (e) { if (!quiet) alertMsg('تعذّرت المزامنة: ' + e.message + '. سيُرفع التسميع لاحقًا.'); }
    finally { syncing = false; }
  }
  async function acctLogin() {
    const srv = byId('ac-srv').value, phone = byId('ac-ph').value, pass = byId('ac-pw').value;
    if (!srv || !phone || !pass) { alertMsg('اكتب عنوان المنصة واسم الدخول وكلمة المرور'); return; }
    try {
      const j = await apiCall('auth.login', { phone, pass }, srv);
      if (j.user.role !== 'student') { alertMsg(`هذا حساب ${j.user.role_name}. يُستعمل من لوحة الويب، وتطبيق الهاتف للطلاب.`); return; }
      const me = await apiCall('auth.me', {}, srv, j.token);
      DB.acct = { server: srv, token: j.token, user: j.user, inst: me.inst && me.inst.name, halaqa: me.halaqa, pending: [], assignments: [] };
      save(); await sync(true);
      if (view === 'home') await go('home'); else { await V.settings(); const h = byId('acct-h'); if (h) { h.tabIndex = -1; h.focus(); } }
      alertMsg(`مرحبًا ${j.user.name}. ارتبطتَ بـ ${DB.acct.inst || 'مؤسستك'}${me.halaqa ? '، حلقة ' + me.halaqa.name : ''}.`);
    } catch (e) { alertMsg('تعذّر الدخول: ' + e.message); }
  }
  function acctHome() {
    const A = DB.acct; if (!A) return '';
    const L = (A.assignments || []).filter((a) => a.done == null);
    return `<section class="card" aria-label="أورادي"><h3>أورادي من ${esc(A.halaqa ? A.halaqa.teacher || 'محفّظي' : 'محفّظي')}</h3>
      ${A.active === false ? `<p class="muted">${esc(A.reason || 'اشتراك المؤسسة غير فعّال')}</p>` : ''}
      ${L.length ? `<ul class="mastery">${L.map((a) => `<li><span>${esc(a.kind)}: سورة ${esc(a.surah)} من ${ar(a.a1)} إلى ${ar(a.a2)}${a.riwaya && a.riwaya !== 'hafs' ? ' — ' + esc(RW[a.riwaya] || '') : ''}${a.due ? ' — قبل ' + new Date(a.due * 1000).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' }) : ''}${a.note ? ' — ' + esc(a.note) : ''}</span> <button type="button" data-a="do-assign" data-id="${a.id}">سمّعه</button></li>`).join('')}</ul>` : '<p>لا أوراد جديدة. راجِع محفوظك.</p>'}
      ${(A.pending || []).length ? `<p class="muted">${ar(A.pending.length)} تسميع لم يُرفع بعد.</p>` : ''}
      <div class="row"><button type="button" data-a="acct-sync">مزامنة الآن</button></div></section>`;
  }
  function acctSettings() {
    const A = DB.acct;
    if (A) return `<section class="card"><h3 id="acct-h">حسابي في المؤسسة</h3><p>${esc(A.user.name)} — ${esc(A.inst || '')}${A.halaqa ? '، ' + esc(A.halaqa.name) : ''}</p>
      <p class="muted">آخر مزامنة: ${A.last ? new Date(A.last).toLocaleString('ar-EG') : 'لم تتم'}.</p>
      <div class="row"><button type="button" data-a="acct-sync">مزامنة الآن</button> <button type="button" data-a="acct-out">خروج من الحساب</button></div></section>`;
    return `<section class="card"><h3 id="acct-h">الارتباط بحلقتي</h3><p class="muted">إن كنت في كُتّاب أو مؤسسة تستعمل تالين فادخل بالبيانات التي أعطاك إياها محفّظك، ليصلك وردك ويصل تسميعك إليه. وإلا فالتطبيق يعمل كاملًا بلا حساب.</p>
      <form data-f="acct"><div class="row"><label for="ac-srv">عنوان المنصة</label><input id="ac-srv" type="text" dir="ltr" value="${esc(window.TALEEN_SERVER || '')}" placeholder="example.com/taleen/server"></div>
      <div class="row"><label for="ac-ph">اسم الدخول</label><input id="ac-ph" type="text" dir="ltr" autocomplete="username"></div>
      <div class="row"><label for="ac-pw">كلمة المرور</label><input id="ac-pw" type="password" dir="ltr" autocomplete="current-password"></div>
      <div class="row"><button type="submit" class="primary">دخول</button></div></form></section>`;
  }

  // ------------------------------------------------------------------ 2.3.0: الأوسمة وتحدي الحلقة في الرئيسية
  function badgesHome() {
    const A = DB.acct; if (!A) return '';
    const B = A.badges || []; const rk = A.rank;
    if (!B.length && !rk) return '';
    return `<section class="card" aria-label="أوسمتي وحلقتي">
      ${rk ? `<h3>تحدي الحلقات هذا الأسبوع</h3><p><span class="rank">${ar(rk.rank)}</span> حلقتك «${esc(rk.name)}» في المركز ${ar(rk.rank)} من ${ar(rk.of)}.</p>` : ''}
      ${B.length ? `<h3>أوسمتي (${ar(B.length)})</h3><ul class="badges">${B.map((b) => `<li class="got"><b>${esc(b.title)}</b><span>${esc(b.desc)}</span></li>`).join('')}</ul>` : ''}</section>`;
  }

  // ------------------------------------------------------------------ 2.3.0: التسميع المباشر (الطالب)
  const AGORA_SDK = 'https://download.agora.io/sdk/release/AgoraRTC_N-4.24.8.js';
  const LV = { timer: null, client: null, mic: null, id: 0, joined: false, marks: 0, hintSeq: 0, lastStatus: '' };
  function loadScript(src) { return new Promise((res, rej) => { if (window.AgoraRTC) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('تعذّر تحميل المكالمة. تأكد من الإنترنت.')); document.head.appendChild(s); }); }
  async function liveLeave() {
    clearInterval(LV.timer); LV.timer = null;
    try { if (LV.mic) LV.mic.close(); if (LV.client) await LV.client.leave(); } catch { /* */ }
    LV.client = null; LV.mic = null; LV.joined = false;
  }
  async function liveJoin(id) {
    const A = DB.acct; const j = await apiCall('live.join', { id }, A.server, A.token);
    await loadScript(AGORA_SDK);
    const c = window.AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    c.on('user-published', async (user, type) => { await c.subscribe(user, type); if (type === 'audio') user.audioTrack.play(); live('الشيخ معك الآن، ابدأ القراءة'); });
    c.on('user-left', () => alertMsg('خرج الشيخ من المكالمة'));
    await c.join(j.app_id, j.channel, j.token, j.uid);
    LV.mic = await window.AgoraRTC.createMicrophoneAudioTrack();
    await c.publish([LV.mic]);
    LV.client = c; LV.joined = true;
  }
  // بطاقة الرئيسية: هل الشيخ متاح؟
  async function liveCard() {
    const A = DB.acct; const el = byId('live-card'); if (!A || !el) return;
    try {
      const j = await apiCall('live.status', {}, A.server, A.token);
      if (!j.ready) { el.innerHTML = ''; return; }
      if (j.session) { el.innerHTML = `<section class="card live-card"><h3>التسميع المباشر</h3><p>${j.session.status === 'active' ? 'جلستك مع الشيخ جارية الآن.' : `أنت في الانتظار، ترتيبك ${ar(j.position)}.`}</p><div class="row"><button type="button" class="primary" data-a="live-open">افتح الجلسة</button></div></section>`; return; }
      el.innerHTML = `<section class="card live-card"><h3>التسميع المباشر مع ${esc(j.teacher || 'الشيخ')}</h3>
        <p>${j.available ? '<span class="badge">متاح الآن</span> سمّع على شيخك بالصوت، وهو يصحّح لك مباشرة.' : '<span class="badge warn">غير متاح الآن</span> يظهر الزر حين يتيح الشيخ نفسه.'}</p>
        ${j.available ? '<div class="row"><button type="button" class="primary" data-a="live-req">اطلب تسميعًا مباشرًا</button></div>' : ''}</section>`;
    } catch { el.innerHTML = ''; }
  }
  V.live = async function () {
    const A = DB.acct; if (!A) { await go('home'); return; }
    let j; try { j = await apiCall('live.status', {}, A.server, A.token); } catch (e) { $m.innerHTML = `<h2>التسميع المباشر</h2><p>${esc(e.message)}</p>`; return; }
    const x = j.session;
    if (!x) { await liveLeave(); $m.innerHTML = `<h2>التسميع المباشر</h2><p>لا جلسة الآن.</p><div class="row"><button type="button" data-a="go-home">الرئيسية</button></div>`; return; }
    LV.id = x.id;
    $m.innerHTML = `<h2>التسميع المباشر</h2>
      <section class="hero live-hero" aria-label="المكالمة"><p class="big">${esc(x.teacher)}</p>
        <p id="lv-state" role="status">${x.status === 'waiting' ? `في الانتظار، ترتيبك ${ar(j.position)}. سيبدأ الشيخ معك حين يحين دورك.` : LV.joined ? 'أنت في المكالمة' : 'جارٍ الاتصال…'}</p>
        <p class="pos">سورة ${esc(x.surah)} من ${ar(x.a1)} إلى ${ar(x.a2)}</p>
        <div class="row">${x.status === 'active' ? '<button type="button" data-a="live-mute" aria-pressed="false">كتم صوتي</button>' : ''}<button type="button" class="danger" data-a="live-cancel">${x.status === 'waiting' ? 'إلغاء الطلب' : 'مغادرة'}</button></div></section>
      <p id="lv-hint" class="card" role="alert" ${x.hint ? '' : 'hidden'}>${esc(x.hint)}</p>
      <h3>تصحيح الشيخ</h3><ul id="lv-marks" class="log" aria-label="تصحيح الشيخ">${liveMarks(x.marks)}</ul>
      <p class="muted">التصحيح الآلي متوقف أثناء المكالمة لأن الميكروفون مشغول بها، والشيخ يصحّح لك بنفسه وتظهر علاماته هنا فورًا.</p>`;
    LV.marks = x.marks.length; LV.hintSeq = x.hint_seq; LV.lastStatus = x.status;
    if (R.active) await stopReciting(true);
    clearInterval(LV.timer); LV.timer = setInterval(liveTick, 2500);
    if (x.status === 'active' && !LV.joined) { try { await liveJoin(x.id); const st = byId('lv-state'); if (st) st.textContent = 'أنت في المكالمة'; live('دخلت المكالمة'); } catch (e) { alertMsg('تعذّر الاتصال: ' + e.message); } }
  };
  const liveMarks = (M) => M.map((m) => `<li class="${['تنبيه', 'تردد', 'زيادة'].includes(m.k) ? 'warn' : ''}"><span class="k">${esc(m.k)}:</span> <span class="w">${esc(m.w)}</span> — الآية ${ar(m.a)}</li>`).reverse().join('') || '<li class="info">لا تصحيح بعد. بارك الله فيك.</li>';
  async function liveTick() {
    if (view !== 'live') { await liveLeave(); return; }
    const A = DB.acct; if (!A || !LV.id) return;
    try {
      const j = await apiCall('live.poll', { id: LV.id }, A.server, A.token); const x = j.session;
      if (x.status !== LV.lastStatus) {
        LV.lastStatus = x.status;
        if (x.status === 'active') { vibrate('located'); alertMsg('بدأ الشيخ الجلسة معك'); await V.live(); return; }
        if (x.status === 'ended') {
          await liveLeave(); vibrate('done');
          const r = x.result || {}; await sync(true);
          $m.innerHTML = `<h2>انتهى التسميع المباشر</h2><section class="card score"><div class="ring" style="--p:${r.pct || 0}" aria-hidden="true"><b>${ar(r.pct || 0)}٪</b></div><p><strong>${esc(r.grade || '')}</strong>${r.errs ? ' — ' + errN(+r.errs) : ''}</p>${r.note ? `<p>ملاحظة الشيخ: ${esc(r.note)}</p>` : ''}</section><div class="row"><button type="button" class="primary" data-a="go-home">الرئيسية</button></div>`;
          const h = $m.querySelector('h2'); h.tabIndex = -1; h.focus(); say(`انتهى التسميع المباشر. ${r.grade || ''}`); return;
        }
        if (x.status === 'cancel') { await liveLeave(); alertMsg('أُلغي الطلب'); await go('home'); return; }
      }
      if (x.marks.length !== LV.marks) {
        const ul = byId('lv-marks'); if (ul) ul.innerHTML = liveMarks(x.marks);
        if (x.marks.length > LV.marks) { const m = x.marks[x.marks.length - 1]; vibrate(m.k === 'نقص' ? 'miss' : m.k === 'تنبيه' ? 'unclear' : 'sub'); alertMsg(`${m.k}: ${m.w}، الآية ${m.a}`); }
        LV.marks = x.marks.length;
      }
      if (x.hint_seq !== LV.hintSeq) { LV.hintSeq = x.hint_seq; const h = byId('lv-hint'); if (h) { h.hidden = false; h.textContent = x.hint; } vibrate('located'); }
      if (x.status === 'waiting') { const st = byId('lv-state'); const s = await apiCall('live.status', {}, A.server, A.token).catch(() => null); if (st && s) st.textContent = `في الانتظار، ترتيبك ${ar(s.position)}. سيبدأ الشيخ معك حين يحين دورك.`; }
    } catch { /* نحاول في الدورة التالية */ }
  }

  // ------------------------------------------------------------------ الشاشات
  // ------------------------------------------------------------------ 2.4.0: التحديث التلقائي للتطبيق
  // الواجهة بتتحدّث لوحدها من الخادم (موقّعة بمفتاح التطبيق)؛ ولما التحديث يحتاج APK جديد بيظهر زرار تنزيل.
  const UP = P.TaleenUpdate; const WEB = +window.TALEEN_WEB || 0;
  const UPD = { state: '', web: 0, msg: '', last: 0, apk: null, code: 0, forced: false };
  // 2.5.0: ملف التطبيق (APK) الجديد اللي المطوّر نشره على المنصة
  async function checkApk() {
    if (!UP || !NATIVE || !window.TALEEN_SERVER) return;
    try {
      if (!UPD.code) UPD.code = +(await UP.info()).versionCode || 0;
      const r = await apiCall('app.latest', {}, window.TALEEN_SERVER);
      UPD.apk = r.code && UPD.code && r.code > UPD.code ? r : null;
      UPD.forced = !!(UPD.apk && UPD.apk.force);
      if (UPD.forced) forcedScreen(); else if (view === 'home') updHome();
    } catch { /* من غير نت: نكمّل عادي */ }
  }
  function forcedScreen() {
    const a = UPD.apk; byId('bnav').hidden = true; byId('bnav').style.display = 'none';
    $m.innerHTML = `<h2>تحديث تالين مطلوب</h2><section class="card"><p>صدر إصدار جديد من التطبيق، ولا بد من تنزيله لمتابعة الاستعمال. بياناتك وسجلك محفوظة.</p>
      ${a.notes ? `<p><strong>الجديد:</strong> ${esc(a.notes)}</p>` : ''}${a.size ? `<p class="muted">الحجم ${ar((a.size / 1048576).toFixed(1))} ميجا</p>` : ''}
      <div class="row"><button type="button" class="primary" data-a="upd-apk">تنزيل الإصدار الجديد</button></div>
      <p class="muted">بعد التنزيل افتح الملف واضغط «تحديث». إن سألك الهاتف عن السماح بالتثبيت من هذا المصدر فاسمح له.</p></section>`;
    const h = $m.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus(); }
  }
  const otaUrl = () => { const u = apiUrl(window.TALEEN_SERVER); return u ? u.replace(/\/api\.php$/, '').replace(/\/server$/, '') + '/www/' : ''; };
  async function checkUpdate(manual) {
    if (!UP || !NATIVE || !otaUrl()) { if (manual) live('التحديث التلقائي يعمل في تطبيق الهاتف فقط'); return; }
    if (UPD.state === 'busy') return;
    UPD.state = 'busy'; UPD.last = Date.now(); if (manual) { live('أبحث عن تحديث…'); updRender(); }
    try {
      const r = await UP.prepare({ url: otaUrl(), current: WEB });
      UPD.web = r.web || 0;
      UPD.state = r.status === 'ready' ? 'ready' : r.status === 'native' ? 'native' : r.status === 'busy' ? 'busy' : 'none';
      if (manual) live(UPD.state === 'ready' ? 'التحديث جاهز. اضغط «تطبيق التحديث الآن»' : UPD.state === 'native' ? 'يوجد إصدار جديد من التطبيق يحتاج تنزيله' : 'التطبيق محدّث');
    } catch (e) { UPD.state = 'error'; UPD.msg = e.message || ''; if (manual) alertMsg('تعذّر البحث عن تحديث: ' + UPD.msg); }
    updRender(); if (view === 'home') updHome();
  }
  async function bootUpdate() {
    if (!UP || !NATIVE) return;
    try {
      await UP.ready();
      const i = await UP.info();
      // تحديث اتجهّز في المرة اللي فاتت: يتطبّق دلوقتي في أول الفتح قبل ما الطالب يبدأ
      if (i.prepared > WEB && view === 'home') { live('جارٍ تطبيق تحديث تالين'); await UP.activate(); return; }
    } catch { /* نكمّل عادي */ }
    checkApk();
    setTimeout(() => checkUpdate(false), 4000);
    setInterval(() => { if (Date.now() - UPD.last > 6 * 3600e3) checkUpdate(false); }, 15 * 60e3);
  }
  function updHome() {
    const el = byId('upd-card'); if (!el) return;
    const a = UPD.apk;
    el.innerHTML = a || UPD.state === 'native' ? `<section class="card" aria-label="تحديث التطبيق"><h3>إصدار جديد من تالين</h3>
      <p>يوجد إصدار جديد من التطبيق يلزم تنزيله مرة واحدة، وبياناتك وسجلك محفوظة.</p>${a && a.notes ? `<p><strong>الجديد:</strong> ${esc(a.notes)}</p>` : ''}
      <div class="row"><button type="button" class="primary" data-a="upd-apk">تنزيل الإصدار الجديد</button></div></section>` : '';
  }
  function updRender() {
    const el = byId('upd-box'); if (!el) return;
    if (UPD.apk && UPD.state !== 'busy' && UPD.state !== 'ready') UPD.state = 'native';
    const t = { busy: 'جارٍ البحث عن تحديث وتجهيزه…', ready: `التحديث ${ar(UPD.web)} جاهز.`, native: 'يوجد إصدار جديد من التطبيق يحتاج تنزيله.', none: 'التطبيق محدّث.', error: `تعذّر البحث عن تحديث: ${UPD.msg}` }[UPD.state] || '';
    el.innerHTML = `<p>إصدار الواجهة: ${ar(WEB || 0)}${t ? ` — ${esc(t)}` : ''}</p>
      <div class="row">${UPD.state === 'ready' ? '<button type="button" class="primary" data-a="upd-apply">تطبيق التحديث الآن</button>' : UPD.state === 'native' ? '<button type="button" class="primary" data-a="upd-apk">تنزيل الإصدار الجديد</button>' : `<button type="button" data-a="upd-check"${UPD.state === 'busy' ? ' disabled' : ''}>البحث عن تحديث</button>`}</div>`;
  }
  if (UP && UP.addListener) UP.addListener('progress', (e) => { const el = byId('upd-box'); if (el && UPD.state === 'busy') { const p = el.querySelector('p'); if (p) p.textContent = `جارٍ تجهيز التحديث: ${ar(e.done)} من ${ar(e.total)} ملف`; } });

  // 2.5.1: أول فتح من غير حساب: شاشة دخول بحساب الحلقة، أو الاستعمال من غير حساب
  function navShow(on) { const n = byId('bnav'); n.hidden = !on; n.style.display = on ? '' : 'none'; }
  function welcome() {
    navShow(false);
    const other = !window.TALEEN_SERVER;
    $m.innerHTML = `<h2>أهلًا بك في تالين</h2>
      <section class="card"><h3>الدخول بحساب حلقتي</h3>
        <p class="muted">ادخل باسم الدخول وكلمة المرور اللذين أعطاك إياهما محفّظك، ليصلك وردك ويصل تسميعك إليه وإلى ولي أمرك.</p>
        <form data-f="acct">
          <div class="row"${other ? '' : ' hidden style="display:none"'}><label for="ac-srv">عنوان المنصة</label><input id="ac-srv" type="text" dir="ltr" value="${esc(window.TALEEN_SERVER || '')}" placeholder="example.com/taleen/server"></div>
          <div class="row"><label for="ac-ph">اسم الدخول</label><input id="ac-ph" type="text" dir="ltr" autocomplete="username"></div>
          <div class="row"><label for="ac-pw">كلمة المرور</label><input id="ac-pw" type="password" dir="ltr" autocomplete="current-password"></div>
          <div class="row"><button type="submit" class="primary">دخول</button></div></form>
        ${other ? '' : '<p><button type="button" data-a="acct-other">منصة أخرى؟ غيّر عنوان المنصة</button></p>'}</section>
      <section class="card"><h3>ليس لي حلقة</h3><p class="muted">يمكنك التسميع وحدك ومراجعة حفظك بلا حساب، وربط التطبيق بحلقتك في أي وقت من الإعدادات.</p>
        <div class="row"><button type="button" data-a="solo">متابعة بدون حساب</button></div></section>`;
  }
  function linkCard() {
    if (DB.acct) return '';
    return `<section class="card" aria-label="الارتباط بحلقتي"><h3>اربط تطبيقك بحلقتك</h3><p>ليصلك وردك من محفّظك ويصل تسميعك إليه.</p>
      <div class="row"><button type="button" data-a="go-link">الدخول بحساب حلقتي</button></div></section>`;
  }

  V.home = async function () {
    if (!DB.acct && !DB.solo && !DB.history.length) { welcome(); return; }
    navShow(true);
    const due = dueList(); const last = DB.history[0]; const k = DB.streak;
    const totalAyat = Object.keys(DB.ayah).length;
    const avg = DB.history.length ? Math.round(DB.history.slice(0, 20).reduce((p, x) => p + x.pct, 0) / Math.min(20, DB.history.length)) : 0;
    $m.innerHTML = `<h2 class="sr-only">الرئيسية</h2>
      <section class="hero" aria-label="اليوم">
        <p>${due.length ? 'مراجعة اليوم' : 'ابدأ وِردك'}</p>
        <p class="big">${due.length ? `${ar(due.length)} آية مستحقة` : 'رتّل، وأنا أسمعك'}</p>
        <p>${last ? `آخر تسميع: سورة ${esc(sname(last.s))} من ${ar(last.a1)} إلى ${ar(last.a2)} — ${esc(last.grade)} (${ar(last.pct)}٪)` : 'اختر سورة واقرأ من حفظك، وسأصحح لك فورًا كتابةً واهتزازًا وصوتًا.'}</p>
        <div class="row"><button type="button" class="primary" data-a="go-recite">${icon('mic')} سمّعني الآن</button>${due.length ? ` <button type="button" data-a="go-review">${icon('review')} ابدأ المراجعة</button>` : ''}</div>
      </section>
      <div class="stats" role="list">
        <div class="stat" role="listitem"><b>${ar(k.days || 0)}</b><span>يومًا متتاليًا</span></div>
        <div class="stat" role="listitem"><b>${ar(totalAyat)}</b><span>آية سمّعتها</span></div>
        <div class="stat" role="listitem"><b>${ar(avg)}٪</b><span>متوسط الإتقان</span></div>
      </div>
      <div id="upd-card"></div>${acctHome()}${linkCard()}<div id="live-card"></div>${badgesHome()}
      <section class="card"><h3>كيف أستعمل تالين؟</h3><ol>
        <li>من «سمّعني» اختر الرواية والسورة والآيات، أو فعّل «البدء من أي موضع».</li>
        <li>اضغط «اسمعني» واقرأ من حفظك بصوت واضح.</li>
        <li>عند الخطأ: يُكتب التصحيح، ويهتز الهاتف بنمط لكل نوع، ويُنطق الصواب أو تسمعه بصوت القارئ.</li>
        <li>إذا توقفت لقّنتك الكلمة التالية، ثم بداية الآية، ثم أسمعتك الآية كاملة.</li></ol></section>`;
    liveCard(); updHome();
  };
  function surahOptions(sel) { return META.surahs.map((x) => `<option value="${x.n}"${x.n === +sel ? ' selected' : ''}>${ar(x.n)}. ${esc(x.name)}</option>`).join(''); }
  V.recite = async function () {
    const c = ST(); const A = await ayahsOf(c.riwaya, c.surah); const n = A.length;
    if (+c.to > n || +c.to < 1) c.to = n; if (+c.from > n) c.from = 1;
    $m.innerHTML = `<h2>سمّعني</h2>
      <section class="card" aria-label="إعداد التسميع">
        <div class="row"><label for="f-r">الرواية</label><select id="f-r" data-s="riwaya">${Object.entries(RW).map(([k, v]) => `<option value="${k}"${c.riwaya === k ? ' selected' : ''}>${v}</option>`).join('')}</select></div>
        <div class="row"><label for="f-s">السورة</label><select id="f-s" data-s="surah">${surahOptions(c.surah)}</select></div>
        <div class="row"><label for="f-from">من الآية</label><input id="f-from" type="number" min="1" max="${n}" value="${c.from}" data-s="from" size="4"> <label for="f-to">إلى</label><input id="f-to" type="number" min="1" max="${n}" value="${c.to}" data-s="to" size="4"> <span class="muted">(عدد آياتها ${ar(n)} في هذه الرواية)</span></div>
        <div class="row"><label for="f-m">الطريقة</label><select id="f-m" data-s="mode"><option value="tasmee"${c.mode === 'tasmee' ? ' selected' : ''}>تسميع من حفظي</option><option value="test"${c.mode === 'test' ? ' selected' : ''}>اختبرني: أقرأ بداية آية وأنت تكمل</option><option value="next"${c.mode === 'next' ? ' selected' : ''}>ما بعدها: أُسمعك آية وتقرأ التي بعدها</option></select></div>
        <div class="row"><label><input type="checkbox" data-s="auto"${c.auto ? ' checked' : ''}> البدء من أي موضع في السورة (يعرف مكانك وحده)</label></div>
        <div class="row"><label for="f-l">الدقة</label><select id="f-l" data-s="level"><option value="easy"${c.level === 'easy' ? ' selected' : ''}>مبتدئ — يتسامح في الصغائر</option><option value="mid"${c.level === 'mid' ? ' selected' : ''}>متوسط</option><option value="strict"${c.level === 'strict' ? ' selected' : ''}>إجازة — يحسب كل شيء</option></select></div>
      </section>
      <div class="mic-wrap"><button type="button" id="mic" class="mic" aria-pressed="false" data-a="mic">${icon('mic')}<span>اسمعني</span></button>
        <p id="rpos" class="pos" aria-live="off"></p><div class="progress" style="width:100%" aria-hidden="true"><i id="rprog"></i></div></div>
      ${c.showText ? '<p id="rayah" class="ayah" lang="ar"></p>' : ''}
      ${c.typeMode ? `<form class="typebox" data-f="type"><label class="sr-only" for="f-type">اكتب ما تقرؤه</label><input id="f-type" type="text" placeholder="وضع التجربة: اكتب كلمات الآية ثم أرسل"><button type="submit">إرسال</button></form>` : ''}
      <div class="row"><button type="button" data-a="hint">تلقين</button> <button type="button" data-a="listen-ayah">استمع للآية الحالية</button></div>
      <h3>التصحيح</h3><ul id="rlog" class="log" aria-label="الأخطاء"></ul>`;
  };
  V.report = async function () {
    const r = R.last || DB.history[0];
    if (!r) { $m.innerHTML = '<h2>النتيجة</h2><p>لا يوجد تسميع بعد.</p>'; return; }
    $m.innerHTML = `<h2>نتيجة التسميع</h2>
      <section class="card score"><div class="ring" style="--p:${r.pct}" aria-hidden="true"><b>${ar(r.pct)}٪</b></div>
        <p><strong>${esc(r.grade)}</strong> — ${r.errs ? errN(r.errs) : 'بلا أخطاء، بارك الله فيك'}</p>
        <p class="muted">سورة ${esc(sname(r.s))} من الآية ${ar(r.a1)} إلى ${ar(r.a2)}، برواية ${esc(RW[r.r])}، ${nWords(r.words)} في ${r.dur >= 60 ? ar(Math.floor(r.dur / 60)) + ' دقيقة و' : ''}${ar(r.dur % 60)} ثانية.</p></section>
      ${r === R.last && R.lastAudioUrl ? `<section class="card"><h3>تسجيل تسميعك</h3><audio controls preload="none" src="${R.lastAudioUrl}" aria-label="تسجيل تسميعك"></audio></section>` : ''}
      ${r.log.length ? `<h3>المواضع</h3><ul class="log">${r.log.map((x) => `<li class="${x.cls}"><span class="k">${esc(x.k)}:</span> ${x.h}</li>`).join('')}</ul>` : ''}
      <div class="row"><button type="button" class="primary" data-a="again">أعد التسميع</button>${r.errs ? ' <button type="button" data-a="fix">سمّع مواضع الخطأ فقط</button>' : ''} <button type="button" data-a="go-home">الرئيسية</button></div>`;
  };
  V.review = async function () {
    const due = dueList(); const weak = weakList(15);
    const groups = {}; due.forEach((x) => { (groups[x.s] = groups[x.s] || []).push(x.a); });
    $m.innerHTML = `<h2>المراجعة</h2>
      <p class="muted">يحسب تالين لكل آية سمّعتها موعد مراجعتها قبل أن تُنسى: الآية التي أخطأت فيها تعود غدًا، والمتقنة تتباعد مراجعتها.</p>
      <h3>المستحق اليوم (${ar(due.length)} آية)</h3>
      ${Object.keys(groups).length ? `<ul class="mastery">${Object.entries(groups).map(([s, L]) => `<li><span>سورة ${esc(sname(+s))}: ${ar(L.length)} آية (من ${ar(Math.min(...L))} إلى ${ar(Math.max(...L))})</span> <button type="button" data-a="rev" data-s="${s}" data-f="${Math.min(...L)}" data-t="${Math.max(...L)}">راجِعها</button></li>`).join('')}</ul>` : '<p>لا شيء مستحق الآن. أحسنت.</p>'}
      <h3>نقاطك الضعيفة</h3>
      ${weak.length ? `<ul class="mastery">${weak.map((x) => `<li><span>سورة ${esc(sname(x.s))} الآية ${ar(x.a)} — أخطأت ${ar(x.x.e)} ${x.x.e > 2 && x.x.e < 11 ? 'مرات' : 'مرة'}</span> <button type="button" data-a="rev" data-s="${x.s}" data-f="${x.a}" data-t="${x.a}">سمّعها</button> <button type="button" data-a="play" data-s="${x.s}" data-f="${x.a}">استمع</button></li>`).join('')}</ul>` : '<p>لم تُسجَّل أخطاء بعد.</p>'}`;
  };
  V.progress = async function () {
    const started = [...new Set(Object.keys(DB.ayah).map((k) => +k.split(':')[0]))].sort((p, q) => p - q);
    $m.innerHTML = `<h2>سجلّي</h2>
      <h3>إتقان السور</h3>
      ${started.length ? `<ul class="mastery">${started.map((s) => { const m = mastery(s); return `<li><span>${esc(sname(s))}</span><span class="bar" aria-hidden="true"><i style="width:${m.pct}%"></i></span><span>${ar(m.pct)}٪ <span class="muted">(${ar(m.seen)} من ${ar(m.tot)} آية)</span></span></li>`; }).join('')}</ul>` : '<p>لم تسمّع شيئًا بعد.</p>'}
      <h3>آخر جلسات التسميع</h3>
      ${DB.history.length ? `<ul class="mastery">${DB.history.slice(0, 30).map((h, i) => `<li><span>${new Date(h.t).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' })} — ${esc(sname(h.s))} ${ar(h.a1)}–${ar(h.a2)} (${esc((RW[h.r] || '').split(' عن ')[0])}): ${esc(h.grade)} ${ar(h.pct)}٪</span> <button type="button" data-a="open-rep" data-i="${i}">التفاصيل</button></li>`).join('')}</ul>` : '<p>لا جلسات بعد.</p>'}
      <div class="row"><button type="button" data-a="export">نسخة احتياطية</button> <button type="button" data-a="import">استعادة</button></div>`;
  };
  V.settings = async function () {
    const c = ST();
    const sel = (id, key, opts) => `<select id="${id}" data-s="${key}">${opts.map(([v, l]) => `<option value="${v}"${String(c[key]) === String(v) ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
    $m.innerHTML = `<h2>الإعدادات</h2>
      <section class="card"><h3>التصحيح</h3>
        <div class="row"><label for="s-eng">المصحّح</label>${sel('s-eng', 'engine', [['local', 'على الهاتف: يسمع الحروف والتشكيل والمدود (حفص، بلا إنترنت)'], ['google', 'خدمة جوجل: الكلمات فقط (كل الروايات، يحتاج إنترنت)']])}</div>
        <div class="row"><label for="s-v">التصحيح المسموع</label>${sel('s-v', 'voice', [['tts', 'صوت ناطق يقول الخطأ والصواب'], ['word', 'صوت القارئ يتلو الكلمة الصحيحة (حفص)'], ['ayah', 'صوت القارئ يتلو الآية كاملة'], ['off', 'بلا صوت (كتابة واهتزاز فقط)']])}</div>
        <div class="row"><label><input type="checkbox" data-s="vibrate"${c.vibrate ? ' checked' : ''}> الاهتزاز عند الخطأ (نمط مختلف لكل نوع)</label></div>
        <div class="row"><label for="s-rate">سرعة الصوت الناطق</label>${sel('s-rate', 'rate', [['0.8', 'بطيئة'], ['1', 'عادية'], ['1.25', 'سريعة']])}</div>
        <div class="row"><label for="s-h">التلقين بعد توقف</label>${sel('s-h', 'hintSec', [['0', 'بلا تلقين'], ['5', '٥ ثوانٍ'], ['7', '٧ ثوانٍ'], ['10', '١٠ ثوانٍ'], ['15', '١٥ ثانية']])}</div>
        <div class="row"><label for="s-rec">قارئ رواية حفص</label>${sel('s-rec', 'reciter', [['Husary_128kbps', 'محمود خليل الحصري'], ['Minshawy_Murattal_128kbps', 'محمد صديق المنشاوي'], ['Alafasy_128kbps', 'مشاري العفاسي'], ['Abdul_Basit_Murattal_192kbps', 'عبد الباسط عبد الصمد']])}</div>
        <p class="muted">أنماط الاهتزاز: الإبدال اهتزازة، والنقص ثلاث قصيرة، والقفز طويلة، والمتشابه سريعة متتابعة، والرواية الأخرى اثنتان.</p></section>
      <section class="card"><h3>العرض</h3>
        <div class="row"><label><input type="checkbox" data-s="showText"${c.showText ? ' checked' : ''}> إظهار نص الآية أثناء التسميع (للمراجعة لا للاختبار)</label></div>
        <div class="row"><label for="s-lang">لهجة التعرف على الصوت</label>${sel('s-lang', 'lang', [['ar-SA', 'العربية (السعودية)'], ['ar-EG', 'العربية (مصر)'], ['ar-AE', 'العربية (الإمارات)']])}</div>
        <div class="row"><label><input type="checkbox" data-s="typeMode"${c.typeMode ? ' checked' : ''}> وضع التجربة بالكتابة (بدل الميكروفون)</label></div></section>
      ${acctSettings()}
      <section class="card"><h3>عن تالين</h3><p>تالين — منصة تسميع القرآن وتحفيظه. يعمل وحده بلا حساب، أو مربوطًا بحلقتك في مؤسستك فيصل إليك وردك ويصل تسميعك إلى محفّظك وولي أمرك.</p>
        <div id="upd-box"></div>
        <p class="muted">النصوص والخطوط من مصاحف مجمع الملك فهد بالروايات، والتلاوات من everyayah.com وmp3quran.net وquran.com. المصحّح على الهاتف مبني على نموذج HisnLabs Tajweed (رخصة Apache-2.0)، يسمع الحروف والحركات والمدود والغنة والقلقلة في رواية حفص، وقد يخطئ أحيانًا؛ فهو عون على المراجعة لا بديل عن الشيخ. وخدمة جوجل تكشف أخطاء الكلمات فقط.</p></section>`;
    updRender();
  };

  // ------------------------------------------------------------------ الأحداث
  $m.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-a]'); if (!b) return; const d = b.dataset;
    switch (d.a) {
      case 'go-recite': await go('recite'); break;
      case 'go-review': await go('review'); break;
      case 'go-home': await go('home'); break;
      case 'solo': DB.solo = true; save(); await go('home'); live('يمكنك ربط التطبيق بحلقتك في أي وقت من الإعدادات'); break;
      case 'go-link': await go('settings', 'acct-h'); break;
      case 'acct-other': { const r = byId('ac-srv').closest('.row'); r.hidden = false; r.style.display = ''; b.closest('p').remove(); byId('ac-srv').focus(); break; }
      case 'mic': if (R.active) await stopReciting(false); else if (!R.busy) { R.busy = true; try { await startReciting(); } finally { R.busy = false; } } break;
      case 'hint': if (R.active && R.sess) { R.lastProgress = 0; hintTick(); } else live('ابدأ التسميع أولًا'); break;
      case 'listen-ayah': { const w = R.sess && R.words[Math.min(R.sess.p, R.words.length - 1)]; const s = w ? w.s : +ST().surah, a = w ? w.a : +ST().from; await pauseListen(); await playAyah(ST().riwaya, s, a); resumeListen(); break; }
      case 'again': await go('recite'); break;
      case 'fix': { const r = R.last || DB.history[0]; const bad = r.log.map((x) => x.a).filter(Boolean); if (bad.length) { Object.assign(ST(), { surah: r.s, from: Math.min(...bad), to: Math.max(...bad), auto: false, mode: 'tasmee', riwaya: r.r }); save(); } await go('recite'); break; }
      case 'do-assign': { const a = (DB.acct.assignments || []).find((x) => x.id === +d.id); if (a) { Object.assign(ST(), { riwaya: a.riwaya || 'hafs', surah: a.s, from: a.a1, to: a.a2, auto: false, mode: 'tasmee' }); R.nextAssignment = a.id; save(); await go('recite'); live(`ورد ${a.kind}: سورة ${a.surah} من ${ar(a.a1)} إلى ${ar(a.a2)}. اضغط «اسمعني»`); } break; }
      case 'acct-sync': await sync(false); await V[view](); break;
      case 'live-open': await go('live'); break;
      case 'upd-check': await Promise.all([checkUpdate(true), checkApk()]); updRender(); break;
      case 'upd-apply': if (R.active) await stopReciting(true); live('جارٍ تطبيق التحديث'); try { await UP.activate(); } catch (e2) { alertMsg(e2.message); } break;
      case 'upd-apk': { const u = (UPD.apk && UPD.apk.url) || window.TALEEN_APK; try { if (UP) await UP.openUrl({ url: u }); else window.open(u, '_blank'); } catch { window.open(u, '_blank'); } live('فتحت صفحة تنزيل الإصدار الجديد'); break; }
      case 'live-req': {
        const A = DB.acct; const a = (A.assignments || []).find((x) => x.done == null); const c = ST();
        const body = a ? { s: a.s, a1: a.a1, a2: a.a2, riwaya: a.riwaya || 'hafs', assignment_id: a.id } : { s: +c.surah, a1: +c.from || 1, a2: +c.to || +c.from || 1, riwaya: c.riwaya };
        b.disabled = true;
        try { await apiCall('live.request', body, A.server, A.token); live('أُرسل طلبك إلى الشيخ'); await go('live'); } catch (e) { alertMsg(e.message); b.disabled = false; }
        break;
      }
      case 'live-mute': if (LV.mic) { const m = b.getAttribute('aria-pressed') !== 'true'; await LV.mic.setEnabled(!m); b.setAttribute('aria-pressed', String(m)); b.textContent = m ? 'إلغاء الكتم' : 'كتم صوتي'; live(m ? 'كتمت صوتك' : 'صوتك مسموع'); } break;
      case 'live-cancel': {
        const A = DB.acct;
        if (LV.lastStatus === 'waiting') { try { await apiCall('live.cancel', { id: LV.id }, A.server, A.token); } catch { /* */ } await liveLeave(); live('ألغيت الطلب'); await go('home'); }
        else if (confirm('مغادرة المكالمة؟ الشيخ هو الذي ينهي الجلسة ويسجّلها.')) { await liveLeave(); await go('home'); }
        break;
      }
      case 'acct-out': if (confirm('الخروج من حساب المؤسسة؟ يبقى سجلك على الهاتف.')) { DB.acct = null; save(); await V.settings(); live('خرجت من الحساب'); } break;
      case 'rev': Object.assign(ST(), { surah: +d.s, from: +d.f, to: +d.t, auto: false, mode: 'tasmee' }); save(); await go('recite'); break;
      case 'play': await playAyah(ST().riwaya === 'hafs' ? 'hafs' : ST().riwaya, +d.s, +d.f); break;
      case 'open-rep': R.last = DB.history[+d.i]; await go('report'); break;
      case 'export': { const t = JSON.stringify(DB); try { await navigator.clipboard.writeText(t); alertMsg('نُسخت النسخة الاحتياطية. احفظها في رسالة أو ملف.'); } catch { alertMsg('تعذّر النسخ'); } break; }
      case 'import': {
        const t = prompt('الصق النسخة الاحتياطية هنا'); if (!t) break;
        try {
          const s = JSON.parse(t);
          if (!s || typeof s !== 'object' || !Array.isArray(s.history) || typeof s.ayah !== 'object') throw new Error('bad');
          // نحتفظ بحساب المؤسسة الحالي، ونكمل الإعدادات الناقصة من الافتراضي
          DB = { ...DB, history: s.history, ayah: s.ayah || {}, streak: s.streak || { last: '', days: 0 }, settings: { ...DEF, ...(s.settings || {}) } };
          save(); alertMsg('تمت الاستعادة'); await go('progress');
        } catch { alertMsg('النص غير صالح. الصق النسخة الاحتياطية كما نسختها من تالين.'); }
        break;
      }
      default: break;
    }
  });
  $m.addEventListener('change', async (e) => {
    const t = e.target; const k = t.dataset.s; if (!k) return;
    ST()[k] = t.type === 'checkbox' ? t.checked : t.value; save();
    if (view === 'recite' && (k === 'riwaya' || k === 'surah')) { if (k === 'surah') { ST().from = 1; ST().to = 999; } await V.recite(); const el = byId(t.id); if (el) el.focus(); live('تم'); }
    else if (view === 'recite' && (k === 'showText' || k === 'typeMode')) await V.recite();
    else live('حُفظ');
  });
  $m.addEventListener('submit', async (e) => {
    if (e.target.dataset.f === 'acct') { e.preventDefault(); await acctLogin(); return; }
    if (e.target.dataset.f !== 'type') return; e.preventDefault();
    const inp = byId('f-type'); const v = inp.value.trim(); inp.value = '';
    if (!R.active) { live('اضغط «اسمعني» أولًا'); return; }
    onText(v, true); inp.focus();
  });
  document.addEventListener('backbutton', () => { if (view !== 'home') go('home'); });
  if (P.App) P.App.addListener('backButton', () => { if (view !== 'home') go('home'); else P.App.exitApp(); });

  (async function main() {
    buildNav();
    try { await boot(); } catch (e) { $m.innerHTML = '<p>تعذّر تحميل المصحف.</p>'; return; }
    await go('home', null);
    await bootUpdate();
    if (DB.acct) { await sync(true); if (view === 'home') await V.home(); }
    const onResume = () => { sync(true); if (Date.now() - UPD.last > 6 * 3600e3) { checkUpdate(false); checkApk(); } };
    document.addEventListener('resume', onResume);
    if (P.App) P.App.addListener('resume', onResume);
  })();
})();
