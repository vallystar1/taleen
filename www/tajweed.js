/* تالين — «الإمام»: يقارن اللي النموذج سمعه (حروف بحركاتها ومدودها) بالنطق المرجعي للآية، ويطلّع ملاحظة على كل كلمة.
   نقل لمحرك HisnLabs imam.py (Apache-2.0) إلى جافاسكربت، يشتغل في التطبيق من غير نت.
   البيانات: data/tj/hafs/<سورة>.json = لكل آية [phonemes, spans مسطّحة, units, عدد الكلمات]
   unit = [s, e, kind, word, golden, allowed[], rule, char] */
(function (root) {
  'use strict';
  const LONG = new Set(['ا', 'ۥ', 'ۦ']);
  const ONSET = 3;
  const HARAKAT = new Set(['َ', 'ُ', 'ِ']);
  const NASAL = new Set(['ن', 'م']);
  const KINDS = ['madd', 'qalqalah', 'ikhfa', 'iqlab', 'ghunnah', 'idgham_ghunnah', 'shadda', 'idgham'];
  const MADD = {
    NormalMaddRule: [[2], 'المد الطبيعي'], MonfaselMaddRule: [[2, 4, 5], 'المد المنفصل'], MottaselMaddRule: [[4, 5, 6], 'المد المتصل'],
    MottaselMaddPauseRule: [[4, 5, 6], 'المد المتصل وقفا'], LazemMaddRule: [[6], 'المد اللازم'], AaredMaddRule: [[2, 4, 6], 'المد العارض للسكون'],
    LeenMaddRule: [[2, 4, 6], 'مد اللين'], BadalMadd: [[2], 'مد البدل'], LeenHamzaMadd: [[4, 6], 'مد اللين المهموز'],
  };
  const RULES = ['', 'NormalMaddRule', 'MonfaselMaddRule', 'MottaselMaddRule', 'MottaselMaddPauseRule', 'LazemMaddRule', 'AaredMaddRule', 'LeenMaddRule', 'BadalMadd', 'LeenHamzaMadd'];
  const TIME_SIX = 8.3, TIME_FIVE = 7.0;
  const COUNTS = { 2: 'حركتان', 3: 'ثلاث حركات', 4: 'أربع حركات', 5: 'خمس حركات', 6: 'ست حركات' };
  const counts = (n) => (n ? COUNTS[n] || `${n} حركات` : 'بلا مد');
  const VOWEL_NAME = { 'َ': 'فتحة', 'ُ': 'ضمة', 'ِ': 'كسرة' };
  const T = {
    madd_short: '{name}: {heard} بدل {want}', madd_long: '{name}: {heard} بدل {want}', madd_missing: '{name}: المد محذوف',
    madd_added: 'مد زائد في غير موضعه', madd_uneven: '{name}: سوِّ بين المدود ({lens})',
    ghunnah_short: 'الغنة ناقصة: أطِل الغنة حركتين', ikhfa_izhar: 'إخفاء: أظهرتَ النون، والصواب إخفاؤها مع الغنة',
    ikhfa_short: 'إخفاء: الغنة قصيرة', iqlab_missed: 'إقلاب: تُقلب النون ميمًا مخفاة مع الغنة',
    idgham_missed: 'إدغام: أظهرتَ النون، والصواب إدغامها في {letter}', idgham_ghunnah_short: 'إدغام بغنة: الغنة ناقصة',
    shadda_missing: 'الشدة على {letter} غير ظاهرة', qalqalah_missing: 'القلقلة غير ظاهرة على {letter}',
    letter: 'نطقتَ {heard} بدل {want}', vowel: 'الحركة: {heard} بدل {want}', dropped: 'سقط حرف: {want}', added: 'زيادة: {heard}',
    word_missing: 'لم تُقرأ هذه الكلمة',
  };
  const msg = (k, a = {}) => T[k].replace(/\{(\w+)\}/g, (_, x) => (a[x] ?? ''));

  /* ------------------------------------------------ Levenshtein: المسافة وخطوات التحويل (opcodes) */
  function editops(a, b) {
    const n = a.length, m = b.length, W = m + 1;
    const d = new Uint32Array((n + 1) * W);
    for (let j = 0; j <= m; j++) d[j] = j;
    for (let i = 1; i <= n; i++) {
      d[i * W] = i; const ai = a[i - 1];
      for (let j = 1; j <= m; j++) {
        const c = d[(i - 1) * W + j - 1] + (ai === b[j - 1] ? 0 : 1);
        const del = d[(i - 1) * W + j] + 1, ins = d[i * W + j - 1] + 1;
        d[i * W + j] = c < del ? (c < ins ? c : ins) : (del < ins ? del : ins);
      }
    }
    const ops = []; let i = n, j = m;
    while (i > 0 || j > 0) {
      // نفس ترتيب rapidfuzz (اللي بيستعمله Levenshtein.opcodes): حذف، ثم إضافة، ثم قطري
      const cur = d[i * W + j];
      if (i > 0 && d[(i - 1) * W + j] + 1 === cur) { ops.push(['delete', i - 1, j]); i--; continue; }
      if (j > 0 && d[i * W + j - 1] + 1 === cur) { ops.push(['insert', i, j - 1]); j--; continue; }
      if (a[i - 1] !== b[j - 1]) ops.push(['replace', i - 1, j - 1]);
      i--; j--;
    }
    return { dist: d[n * W + m], ops: ops.reverse() };
  }
  function distance(a, b) { return editops(a, b).dist; }
  // نفس شكل Levenshtein.opcodes: [tag, i1, i2, j1, j2]
  function opcodes(a, b) {
    const { ops } = editops(a, b); const out = [];
    let i = 0, j = 0;
    const push = (tag, i1, i2, j1, j2) => {
      const l = out[out.length - 1];
      if (l && l[0] === tag && l[2] === i1 && l[4] === j1) { l[2] = i2; l[4] = j2; } else out.push([tag, i1, i2, j1, j2]);
    };
    for (const [tag, si, dj] of ops) {
      if (si > i || dj > j) { // جزء متساوي قبل الخطوة
        const k = tag === 'insert' ? Math.min(si - i, dj - j + (tag === 'insert' ? 0 : 0)) : Math.min(si - i, dj - j);
        push('equal', i, i + k, j, j + k); i += k; j += k;
      }
      if (tag === 'replace') { push('replace', i, i + 1, j, j + 1); i++; j++; }
      else if (tag === 'delete') { push('delete', i, i + 1, j, j); i++; }
      else { push('insert', i, i, j, j + 1); j++; }
    }
    if (i < a.length || j < b.length) push('equal', i, a.length, j, b.length);
    return out;
  }

  /* ------------------------------------------------ المرجع */
  function makeRef(row, words) {
    const [ph, flat, units] = row;
    const spans = []; for (let k = 0; k < flat.length; k += 2) spans.push([flat[k], flat[k + 1]]);
    return {
      words: words || row[4] || spans.map((_, k) => String(k)), phonemes: ph, spans,
      units: units.map((u) => ({ s: u[0], e: u[1], kind: KINDS[u[2]], word: u[3], golden: u[4], allowed: u[5], rule: RULES[u[6]], char: u[7] })),
      ends: [spans.length - 1], riwaya: 'hafs',
    };
  }
  // أكتر من آية ورا بعض (كل آية نَفَس بوقف في آخرها)
  function joinRefs(refs) {
    const out = { words: [], phonemes: '', spans: [], units: [], ends: [], riwaya: 'hafs', ayah: [] };
    refs.forEach((r, ai) => {
      const o = out.phonemes.length, w0 = out.words.length;
      out.words.push(...r.words); out.ayah.push(...r.words.map(() => ai));
      r.spans.forEach(([x, y]) => out.spans.push([x + o, y + o]));
      r.units.forEach((u) => out.units.push({ ...u, s: u.s + o, e: u.e + o, word: u.word + w0 }));
      out.phonemes += r.phonemes; out.ends.push(out.words.length - 1);
    });
    return out;
  }

  /* ------------------------------------------------ أدوات */
  function boundaries(ref, heard, ops) {
    const b = new Array(ref.length + 1).fill(0);
    for (const [, i1, i2, j1, j2] of ops) {
      for (let k = i1; k <= i2; k++) b[k] = j1 + (i2 > i1 ? Math.round((k - i1) * (j2 - j1) / (i2 - i1)) : 0);
    }
    b[ref.length] = heard.length;
    return b;
  }
  function run(heard, a, b, c) {
    let k = -1; for (let x = a; x < b; x++) if (heard[x] === c) { k = x; break; }
    if (k < 0) return [0, a, a];
    let s = k, e = k;
    while (s > 0 && heard[s - 1] === c) s--;
    while (e < heard.length && heard[e] === c) e++;
    return [e - s, s, e];
  }
  function dur(heard, times, s, e) {
    const a = s && HARAKAT.has(heard[s - 1]) ? times[s - 1] : times[s];
    return Math.max(0, times[Math.min(e, times.length - 1)] - a);
  }
  function tempoOf(ref, heard, b, times, tempo) {
    if (!times || times.length !== heard.length + 1) return null;
    const ends = new Set(ref.ends || [ref.words.length - 1]);
    let nat = [];
    for (const u of ref.units) {
      if (u.kind === 'madd' && u.rule === 'NormalMaddRule' && !ends.has(u.word)) {
        const [n, s, e] = run(heard, Math.max(0, b[u.s] - 1), Math.min(heard.length, b[u.e] + 1), u.char);
        if (n >= 1 && n <= 3) nat.push(dur(heard, times, s, e));
      }
    }
    nat = nat.filter((d) => d > 0.08 && d < 2.0);
    if (tempo) { tempo.push(...nat); tempo.splice(0, Math.max(0, tempo.length - 40)); }
    const src = nat.length >= 2 ? nat : (tempo && tempo.length >= 3 ? tempo : []);
    if (!src.length) return null;
    const srt = [...src].sort((x, y) => x - y);
    return srt[Math.floor(srt.length / 2)] / 2;
  }
  function stripLen(s) {
    let out = ''; for (const c of s) if (out[out.length - 1] !== c) out += c;
    return [...out].filter((c) => !LONG.has(c) && !'ںڇ۾'.includes(c)).join('');
  }
  const setOf = (s) => new Set(s);
  const subset = (a, b) => { for (const x of a) if (!b.has(x)) return false; return true; };

  /* ------------------------------------------------ الاستماع */
  function listen(ref, heard, opt = {}) {
    const probs = opt.probs || null, times = opt.times || null, tempo = opt.tempo || null;
    const minProb = opt.minProb ?? 0.3, jaliThr = opt.minProbJali ?? 0.7;
    heard = heard.replace(/ /g, '');
    const P = ref.phonemes;
    const ops = opcodes(P, heard);
    const b = boundaries(P, heard, ops);
    const notes = ref.words.map(() => []);
    const covered = new Array(P.length).fill(false);
    let pos = null, span = [0, 0];
    const unsure = (hs, he, thr) => {
      if (!probs) return false;
      const seg = probs.slice(Math.max(0, hs - 1), Math.min(probs.length, he + 1));
      return seg.length > 0 && Math.min(...seg) < (thr ?? minProb);
    };
    const add = (w, rule, sev, exp, got, kind, a) => { if (unsure(span[0], span[1])) return; notes[w].push({ rule, severity: sev, expected: exp, heard: got, pos, msg: msg(kind, a) }); };
    const count = (s, ch) => { let n = 0; for (const c of s) if (c === ch) n++; return n; };
    const moreNun = (u, hs, he) => count(heard.slice(Math.max(0, hs - 2), he), 'ن') > count(P.slice(Math.max(0, u.s - 2), u.e), 'ن');
    const maddSeen = {}; const maddHeard = ref.words.map(() => []);
    const unit = tempoOf(ref, heard, b, times, tempo);
    for (const u of ref.units) {
      for (let x = u.s; x < u.e; x++) covered[x] = true;
      const hs = b[u.s], he = b[u.e];
      pos = u.s; span = [hs, he];
      if (u.kind === 'madd') {
        let [n, rs, re] = run(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char);
        if (u.rule.startsWith('Leen') && n > 0) n += 1;
        const sym = n; let allowed = u.allowed; let shown = n ? (n <= 3 ? 2 : n <= 5 ? 4 : 6) : 0;
        if (unit && (n === 4 || n === 5)) {
          const tc = dur(heard, times, rs, re) / unit;
          n = tc >= TIME_SIX ? 6 : tc >= TIME_FIVE ? 5 : 4; shown = tc >= TIME_SIX ? 6 : 4;
        }
        const name = MADD[u.rule][1];
        const near = allowed.reduce((p, a) => (Math.abs(a - n) < Math.abs(p - n) ? a : p), allowed[0]);
        (maddSeen[u.rule] = maddSeen[u.rule] || []).push([u.word, sym]);
        if (shown && u.rule !== 'NormalMaddRule') maddHeard[u.word].push({ rule: u.rule, heard: shown, name });
        if (n === 0 && !u.rule.startsWith('Leen')) add(u.word, u.rule, 'jali', u.golden, 0, 'madd_missing', { name });
        else if (Math.abs(n - near) > 1 && !unsure(hs, he)) {
          notes[u.word].push({ rule: u.rule, severity: 'khafi', expected: [...allowed].sort(), heard: n, pos: u.s,
            msg: msg(n > near ? 'madd_long' : 'madd_short', { name, heard: counts(n), want: counts(allowed.includes(u.golden) ? u.golden : near) }) });
        }
      } else if (u.kind === 'qalqalah') {
        if (!heard.slice(Math.max(0, hs - 1), he + 1).includes('ڇ')) add(u.word, 'qalqalah', 'khafi', 'ڇ', '', 'qalqalah_missing', { letter: u.s ? P[u.s - 1] : '' });
      } else if (u.kind === 'ikhfa') {
        const [n] = run(heard, hs, Math.max(he, hs + 1), 'ں');
        if (n === 0 && heard.slice(hs, he + 1).includes('ن')) add(u.word, 'ikhfa', 'khafi', u.golden, 0, 'ikhfa_izhar');
        else if (n && n < u.golden - 1) add(u.word, 'ikhfa', 'khafi', u.golden, n, 'ikhfa_short');
      } else if (u.kind === 'iqlab') {
        if (!heard.slice(Math.max(0, hs - 1), he + 1).includes('۾')) add(u.word, 'iqlab', 'khafi', u.golden, 0, 'iqlab_missed');
      } else if (u.kind === 'ghunnah' || u.kind === 'idgham_ghunnah') {
        const [n] = run(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char);
        if (u.kind === 'idgham_ghunnah' && u.char !== 'ن' && moreNun(u, hs, he)) add(u.word, 'idgham', 'khafi', u.golden, n, 'idgham_missed', { letter: u.char });
        else if (n < u.golden) add(u.word, u.kind, 'khafi', u.golden, n, u.kind === 'ghunnah' ? 'ghunnah_short' : 'idgham_ghunnah_short');
      } else if (u.kind === 'shadda' || u.kind === 'idgham') {
        const [n] = run(heard, Math.max(0, hs - 1), Math.min(heard.length, he + 1), u.char);
        if (u.kind === 'idgham' && moreNun(u, hs, he)) add(u.word, 'idgham', 'khafi', 2, n, 'idgham_missed', { letter: u.char });
        else if (n === 1) add(u.word, 'shadda', 'jali', 2, 1, 'shadda_missing', { letter: u.char });
      }
    }
    const OKSET = new Set([...LONG, 'ڇ', 'ں', '۾', 'ن', 'م']);
    for (const [tag, i1, i2, j1, j2] of ops) {
      if (tag === 'equal') continue;
      const exp = P.slice(i1, i2), got = heard.slice(j1, j2);
      if (i2 > i1 && covered.slice(i1, i2).every(Boolean) && (!got || subset(got, new Set([...setOf(exp), ...OKSET])))) continue;
      if (tag === 'insert' && ref.units.some((u) => u.kind === 'madd' && u.s <= i1 && i1 <= u.e && subset(got, new Set([u.char])))) continue;
      let w = ref.spans.findIndex(([a, z]) => a <= i1 && i1 < z); if (w < 0) w = ref.words.length - 1;
      pos = i1; span = [j1, j2];
      if (i1 < ONSET) continue;
      const ec = stripLen(exp), gc = stripLen(got);
      if (ec === gc) continue;
      if (unsure(j1, j2, jaliThr)) continue;
      if (tag === 'replace' && ec.length === 1 && gc.length === 1 && HARAKAT.has(ec) && HARAKAT.has(gc)) {
        notes[w].push({ rule: 'vowel', severity: 'jali', expected: exp, heard: got, pos: i1, msg: msg('vowel', { want: VOWEL_NAME[ec], heard: VOWEL_NAME[gc] }) });
      } else if (tag === 'replace') add(w, 'letter', 'jali', exp, got, 'letter', { want: exp, heard: got });
      else if (tag === 'delete') {
        if (subset(exp, new Set([...LONG, ...HARAKAT])) && exp.length === 1) continue;
        add(w, 'dropped', 'jali', exp, '', 'dropped', { want: exp });
      } else if (tag === 'insert') {
        if (i1 === 0 || i1 === P.length) continue;
        if (subset(got, LONG)) { if (got.length >= 2) add(w, 'madd_added', 'khafi', '', got, 'madd_added'); continue; }
        if (got.length === 1 && HARAKAT.has(got)) continue;
        add(w, 'added', 'jali', '', got, 'added', { heard: got });
      }
    }
    ref.spans.forEach(([a, z], k) => {
      if (z > a && b[z] - b[a] <= Math.max(0, Math.floor((z - a) / 4))) notes[k] = [{ rule: 'word', severity: 'jali', expected: P.slice(a, z), heard: heard.slice(b[a], b[z]), pos: a, msg: msg('word_missing') }];
    });
    for (const rule of Object.keys(maddSeen)) {
      const seen = maddSeen[rule];
      if (['MonfaselMaddRule', 'MottaselMaddRule', 'AaredMaddRule', 'BadalMadd'].includes(rule) && seen.length >= 2) {
        const lens = seen.map(([, n]) => n).filter(Boolean);
        if (lens.length && Math.max(...lens) - Math.min(...lens) >= 2) {
          const avg = Math.round(lens.reduce((x, y) => x + y, 0) / lens.length);
          const w = seen.reduce((p, x) => (Math.abs(x[1] - avg) > Math.abs(p[1] - avg) ? x : p))[0];
          notes[w].push({ rule: rule + ':uneven', severity: 'khafi', expected: 'same', heard: lens, pos: null, msg: msg('madd_uneven', { name: MADD[rule][1], lens: lens.join(' / ') }) });
        }
      }
    }
    return ref.words.map((w, k) => ({ word: w, index: k, ok: !notes[k].length, notes: notes[k], madd: maddHeard[k] }));
  }

  /* ------------------------------------------------ الطالب قرأ لحد فين؟ (محاذاة: بداية ثابتة أو حرّة، ونهاية حرّة) */
  // يرجّع [أول كلمة، آخر كلمة] من المرجع اللي اتقرت، أو null
  function locate(ref, heard, freeStart) {
    const P = ref.phonemes, n = P.length, m = heard.length;
    if (!m || !n) return null;
    // d[i][j]: أقل تكلفة لمحاذاة heard[0..j) مع P[s..i) (s حرّة لو freeStart)
    let prev = new Int32Array(m + 1), cur = new Int32Array(m + 1);
    const st = new Int32Array(m + 1), stPrev = new Int32Array(m + 1);
    for (let j = 0; j <= m; j++) { prev[j] = j; stPrev[j] = 0; }
    let best = prev[m], bestI = 0, bestS = 0;
    for (let i = 1; i <= n; i++) {
      cur[0] = freeStart ? 0 : i; st[0] = freeStart ? i : 0;
      for (let j = 1; j <= m; j++) {
        const c = prev[j - 1] + (P[i - 1] === heard[j - 1] ? 0 : 1), dl = prev[j] + 1, ins = cur[j - 1] + 1;
        if (c <= dl && c <= ins) { cur[j] = c; st[j] = stPrev[j - 1]; } else if (dl <= ins) { cur[j] = dl; st[j] = stPrev[j]; } else { cur[j] = ins; st[j] = st[j - 1]; }
      }
      if (cur[m] < best || (cur[m] === best && i > bestI && cur[m] < m)) { best = cur[m]; bestI = i; bestS = st[m]; }
      [prev, cur] = [cur, prev]; stPrev.set(st);
    }
    if (best >= m * 0.7) return null; // ما سمعناش حاجة من الآيات دي
    const wordAt = (x) => { for (let k = 0; k < ref.spans.length; k++) if (x < ref.spans[k][1]) return k; return ref.spans.length - 1; };
    let w1 = wordAt(Math.max(0, bestI - 1));
    // لو الكلمة الأخيرة اتقرا أقل من نصها، ما نحسبهاش لسه
    const [a1, z1] = ref.spans[w1]; if (w1 > 0 && bestI - a1 < (z1 - a1) / 2) w1--;
    const w0 = freeStart ? wordAt(bestS) : 0;
    return w1 >= w0 ? [w0, w1] : null;
  }
  // جزء من المرجع (من كلمة لكلمة)
  function sliceRef(ref, w0, w1) {
    const o = ref.spans[w0][0], e = ref.spans[w1][1];
    const out = { words: ref.words.slice(w0, w1 + 1), phonemes: ref.phonemes.slice(o, e), spans: ref.spans.slice(w0, w1 + 1).map(([x, y]) => [x - o, y - o]),
      units: ref.units.filter((u) => u.s >= o && u.e <= e && u.word >= w0 && u.word <= w1).map((u) => ({ ...u, s: u.s - o, e: u.e - o, word: u.word - w0 })),
      ends: (ref.ends || []).filter((k) => k >= w0 && k <= w1).map((k) => k - w0), riwaya: ref.riwaya, ayah: ref.ayah ? ref.ayah.slice(w0, w1 + 1) : null, w0 };
    if (!out.ends.includes(out.words.length - 1)) out.ends.push(out.words.length - 1);
    return out;
  }
  // الوقف في نص الآية (وقفة نفس) بيغيّر آخر الكلمة وأول اللي بعدها: ما نحسبش ده خطأ
  function dropPauseNotes(ref, heard, res, pauses, openEnd) {
    if (!res.length) return res;
    const b = boundaries(ref.phonemes, heard, opcodes(ref.phonemes, heard));
    const soft = new Set(); // [كلمة, 'end'|'start']
    const ayahEnd = new Set(ref.ends || []);
    for (const h of pauses || []) {
      let i = 0; while (i < ref.phonemes.length && b[i] < h) i++;
      const k = ref.spans.findIndex(([x, y]) => i <= y && i >= x);
      if (k >= 0) { soft.add(`${k}:end`); if (k + 1 < ref.spans.length) soft.add(`${k + 1}:start`); }
    }
    if (openEnd && !ayahEnd.has(res.length - 1)) soft.add(`${res.length - 1}:end`);
    soft.forEach((key) => {
      const [k, side] = key.split(':'); const w = res[+k]; if (!w || ayahEnd.has(+k) && side === 'end') return;
      const [x, y] = ref.spans[+k];
      w.notes = w.notes.filter((n) => n.pos == null || n.rule === 'word' || (side === 'end' ? n.pos < y - 3 : n.pos >= x + 3));
      w.ok = !w.notes.length;
    });
    return res;
  }
  // الدرجة: «مبتدئ» الأخطاء الجلية بس، «متوسط» الجلية والمدود، «إجازة» كل الملاحظات
  function counts4(res, level) {
    const bad = (w) => w.notes.some((n) => n.severity === 'jali' || (level === 'strict') || (level !== 'easy' && /Madd/.test(n.rule)));
    const errs = res.filter(bad).length, n = res.length || 1;
    const pct = Math.max(0, Math.round(100 * (n - errs) / n));
    const grade = pct >= 98 ? 'ممتاز' : pct >= 90 ? 'جيد جدًا' : pct >= 80 ? 'جيد' : pct >= 65 ? 'مقبول' : 'يحتاج إلى مراجعة';
    return { errs, pct, grade, words: res.length, bad };
  }

  /* ------------------------------------------------ مخرجات النموذج: أفضل مسار CTC */
  function ctcDecode(lp, frames, nsym, phonemes, seconds, lead) {
    const out = [], probs = [], times = []; let prev = 0, last = -1;
    const step = seconds / frames;
    for (let t = 0; t < frames; t++) {
      let bi = 0, bv = -Infinity; const o = t * nsym;
      for (let k = 0; k < nsym; k++) if (lp[o + k] > bv) { bv = lp[o + k]; bi = k; }
      if (bi !== 0) last = t;
      if (bi !== prev && bi !== 0) { out.push(phonemes[bi - 1]); probs.push(Math.exp(bv)); times.push((t + 0.5) * step - lead); }
      prev = bi;
    }
    times.push(last >= 0 ? (last + 1) * step - lead : 0);
    return { heard: out.join(''), probs, times };
  }

  root.TaleenTajweed = { listen, makeRef, joinRefs, sliceRef, locate, dropPauseNotes, score: counts4, opcodes, distance, ctcDecode, stripLen, KINDS, RULES, MADD };
  if (typeof module !== 'undefined') module.exports = root.TaleenTajweed;
})(typeof window !== 'undefined' ? window : globalThis);
