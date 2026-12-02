'use strict';
/* تالين — محرك التسميع: يطابق ما يقوله القارئ (نص من التعرّف على الكلام) بنص المصحف كلمة بكلمة،
   ويستخرج الأخطاء: إبدال، نقص، زيادة، قفز، خلط بمتشابه، قراءة برواية أخرى. لا يعتمد على الواجهة. */
(function (root) {
  const MARKS = /[ؐ-ًؚ-ٟۖ-ۭـ‌-‏ ]/g;
  function norm(w) {
    return String(w || '').replace(MARKS, '').replace(/ٰ/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/ؤ/g, 'و').replace(/ئ/g, 'ي').replace(/ء/g, '').replace(/[^ء-ي0-9]/g, '');
  }
  const skel = (n) => (n.length > 2 ? n.replace(/[اويء]/g, '') : n);
  function lev(a, b) {
    if (a === b) return 0;
    const m = a.length, n = b.length; if (!m || !n) return m || n;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }
  // درجة التشابه بين كلمتين بعد التطبيع
  function sim(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const sa = skel(a), sb = skel(b);
    // «و» أو «ف» العاطفة قد يفصلها التعرّف أو يلصقها؛ لكن نقصها أو زيادتها في القراءة خطأ إلا في «مبتدئ»
    for (const p of ['و', 'ف', 'ب', 'ل']) { if (a === p + b || b === p + a) return 0.7; }
    // فرق ألف بس في كلمة طويلة (الرحمن/الرحمان، السموات/السماوات) = إملاء الرسم، مش خطأ
    if (Math.min(a.length, b.length) >= 5 && a.replace(/ا/g, '') === b.replace(/ا/g, '')) return 0.95;
    if (sa.length >= 2 && sa === sb) {
      // 2.5.3: نفس الحروف بس آخر الكلمة اتغيّر (العالمين/العالمون، الصالحون/الصالحين) = خطأ إعراب، مش فرق إملاء
      const ea = a.slice(-2), eb = b.slice(-2);
      if (a.length >= 4 && b.length >= 4 && ea !== eb && /[اوين]/.test(ea + eb)) return 0.6;
      return 0.9;
    }

    return 1 - lev(a, b) / Math.max(a.length, b.length);
  }
  const LEVEL = { easy: 0.62, mid: 0.84, strict: 0.9 };
  const JOIN = 0.9; // حد ضمّ كلمتين أو تقسيم كلمة
  const STOP = new Set(['اعوذ', 'بالله', 'من', 'الشيطان', 'الرجيم', 'بسم', 'الله', 'الرحمن', 'الرحيم', 'صدق', 'العظيم']);

  /** words: [{s, a, w (للعرض), n (مطبّع)}] — الكلمات المتوقعة بالترتيب
      opts: {level, index (فهرس ثلاثيات عام), locate(n3) → [{s,a}], variants(s,a) → [{r, n, w}] } */
  function Session(words, opts) {
    this.words = words; this.opts = opts || {}; this.p = 0; this.pending = []; this.events = []; this.done = false;
    this.th = LEVEL[this.opts.level || 'mid'] || 0.72; this.lastOk = -1; this.stats = { ok: 0, sub: 0, miss: 0, add: 0, jump: 0, similar: 0, variant: 0 };
    this.started = !this.opts.autoStart;
    this.heard = [];
  }
  Session.prototype.match = function (i, n) { const e = this.words[i]; return e ? sim(e.n, n) >= this.th : false; };
  Session.prototype.emit = function (ev) { this.events.push(ev); if (this.stats[ev.type] !== undefined) this.stats[ev.type]++; return ev; };
  Session.prototype.variantOf = function (i, n) {
    const e = this.words[i]; if (!e || !this.opts.variants) return null;
    for (const v of this.opts.variants(e.s, e.a) || []) if (sim(v.n, n) >= 0.85 && sim(e.n, n) < 0.85) return v;
    return null;
  };
  Session.prototype.sub = function (i, said) {
    const v = this.variantOf(i, said);
    if (v) return this.emit({ type: 'variant', i, said, r: v.r, w: v.w });
    return this.emit({ type: 'sub', i, said });
  };
  // كلمة واحدة مؤكدة مما سمعه التطبيق
  Session.prototype.feedWord = function (raw) {
    const n = norm(raw); if (!n || this.done) return [];
    this.heard.push(n);
    const before = this.events.length;
    if (!this.started) { this.autoLocate(); return this.events.slice(before); }
    // استعاذة أو بسملة في أول التسميع
    if (this.p === 0 && STOP.has(n) && !this.match(0, n)) return [];
    const W = this.words;
    if (this.lost) {   // بعد الخلط بمتشابه: ننتظر حتى يعود القارئ إلى موضعه ولا نحسب ما بينهما
      for (let k = 0; k <= 3; k++) if (this.match(this.p + k, n)) { this.lost = false; this.pending = []; this.p += k; this.accept(this.p); return this.events.slice(before); }
      if (this.heard.length - this.lostAt > 12) { this.lost = false; this.emit({ type: 'unclear', i: this.p, said: '' }); }
      return this.events.slice(before);
    }
    if (this.match(this.p, n)) { this.accept(this.p); return this.events.slice(before); }
    // كلمة واحدة نطقها التعرف كلمتين: نجرب ضمّ السابقة
    if (this.pending.length) {
      const joined = this.pending[this.pending.length - 1] + n;
      if (this.words[this.p] && sim(this.words[this.p].n, joined) >= Math.max(this.th, JOIN)) { this.pending.pop(); this.accept(this.p); return this.events.slice(before); }
    }
    // كلمتان في المصحف نطقها التعرف كلمة واحدة — بشرط تطابق شبه تام، وأن تكون أقرب إلى الكلمتين معًا
    // منها إلى الثانية وحدها، حتى لا تُبلع كلمة قصيرة نسيها القارئ (مثل «رب» قبل «العالمين»)
    if (W[this.p + 1]) {
      const sj = sim(W[this.p].n + W[this.p + 1].n, n);
      if (sj >= JOIN && sj > sim(W[this.p + 1].n, n)) { this.accept(this.p); this.accept(this.p); return this.events.slice(before); }
    }
    // 2.5.3: كلمة غلط وبعدها الكلمة اللي بعد الموضع = إبدال (قبل ما نعتبرها تكرار لكلمة سابقة شبهها)
    if (this.pending.length && this.match(this.p + 1, n)) return this.skipTo(1, before);
    // تكرار لما سبق: لا يُحسب خطأ
    for (let k = 1; k <= 6; k++) if (this.p - k >= 0 && this.match(this.p - k, n) && sim(W[this.p - k].n, n) > 0.9) { this.pending = []; return []; }
    // نقص كلمة أو كلمتين أو ثلاث
    for (let k = 1; k <= 3; k++) if (this.match(this.p + k, n)) return this.skipTo(k, before);
    this.pending.push(n);
    if (this.pending.length >= 3) this.resolveFar();
    return this.events.slice(before);
  };
  // القارئ وصل للكلمة p+k: اللي قبلها إما إبدال (لو قال كلمة مكانها) أو نقص
  Session.prototype.skipTo = function (k, before) {
    const W = this.words; const pend = this.pending.splice(0);
    for (let j = 0; j < k; j++) {
      if (pend[j]) this.sub(this.p + j, pend[j]);
      else if (this.opts.level === 'easy' && k === 1 && W[this.p].n.length <= 2) { /* حرف عطف أو جر سقط من التعرف غالبًا */ }
      else this.emit({ type: 'miss', i: this.p + j });
    }
    for (let j = k; j < pend.length; j++) this.emit({ type: 'add', i: this.p + k, said: pend[j] });
    this.p += k; this.accept(this.p);
    return this.events.slice(before);
  };
  Session.prototype.accept = function (i) {
    if (this.pending.length && this.opts.level !== 'easy') for (const x of this.pending) this.emit({ type: 'add', i, said: x });
    this.pending = [];
    this.emit({ type: 'ok', i }); this.lastOk = i; this.p = i + 1;
    if (this.p >= this.words.length) { this.done = true; this.emit({ type: 'done' }); }
  };
  // ثلاث كلمات لم تطابق: هل قفز إلى موضع آخر من المقطع؟ أم انتقل إلى آية متشابهة في سورة أخرى؟
  Session.prototype.resolveFar = function () {
    const [a, b, c] = this.pending.slice(-3), W = this.words;
    for (let i = this.p + 4; i < Math.min(W.length - 2, this.p + 1500); i++) {
      if (sim(W[i].n, a) >= this.th && sim(W[i + 1].n, b) >= this.th && sim(W[i + 2].n, c) >= this.th) {
        this.emit({ type: 'jump', from: this.p, to: i });
        this.pending = []; this.p = i; this.accept(i); this.accept(i + 1); this.accept(i + 2);
        return;
      }
    }
    if (this.opts.locate) {
      const here = W[this.p];
      const hits = (this.opts.locate(a + ' ' + b + ' ' + c) || []).filter((x) => !(here && x.s === here.s && Math.abs(x.a - here.a) <= 1));
      if (hits.length) { this.emit({ type: 'similar', i: this.p, at: hits[0], said: [a, b, c].join(' ') }); this.pending = []; this.lost = true; this.lostAt = this.heard.length; return; }
    }
    if (this.pending.length >= 5) { this.emit({ type: 'unclear', i: this.p, said: this.pending.join(' ') }); this.pending = []; this.lost = true; this.lostAt = this.heard.length; }
  };
  // البدء من أي موضع: نعرف مكان القارئ من أول ثلاث كلمات
  Session.prototype.autoLocate = function () {
    const h = this.heard.filter((x) => !STOP.has(x) || this.heard.length > 6);
    if (h.length < 3) return;
    const [a, b, c] = h.slice(-3), W = this.words;
    for (let i = 0; i < W.length - 2; i++) {
      if (sim(W[i].n, a) >= 0.8 && sim(W[i + 1].n, b) >= 0.8 && sim(W[i + 2].n, c) >= 0.8) {
        this.started = true; this.p = i; this.startAt = i;
        this.emit({ type: 'located', i });
        this.accept(i); this.accept(i + 1); this.accept(i + 2);
        return;
      }
    }
  };
  // نهاية مقطع من الكلام: ما بقي معلقًا يُحسم
  Session.prototype.flush = function () {
    const before = this.events.length;
    if (this.started && this.pending.length && this.pending.length < 3) {
      const pend = this.pending.splice(0);
      if (pend.length === 1 && this.words[this.p]) { this.sub(this.p, pend[0]); this.p++; if (this.p >= this.words.length) { this.done = true; this.emit({ type: 'done' }); } }
    }
    return this.events.slice(before);
  };
  Session.prototype.score = function () {
    const covered = Math.max(1, (this.lastOk - (this.startAt || 0)) + 1);
    const errs = this.stats.sub + this.stats.miss + this.stats.jump + this.stats.similar + (this.opts.level === 'easy' ? this.stats.variant : this.stats.add + this.stats.variant);
    const pct = Math.max(0, Math.round(100 * (1 - errs / covered)));
    const grade = pct >= 98 ? 'ممتاز' : pct >= 90 ? 'جيد جدًا' : pct >= 80 ? 'جيد' : pct >= 65 ? 'مقبول' : 'يحتاج إلى مراجعة';
    return { pct, grade, errs, covered };
  };
  // فهرس ثلاثيات للمصحف كله، لكشف المتشابهات والبدء من أي موضع
  function buildIndex(allWords) {
    const idx = new Map();
    for (let i = 0; i < allWords.length - 2; i++) {
      const k = allWords[i].n + ' ' + allWords[i + 1].n + ' ' + allWords[i + 2].n;
      const v = idx.get(k); const e = { s: allWords[i].s, a: allWords[i].a, g: i };
      if (!v) idx.set(k, [e]); else if (v.length < 12) v.push(e);
    }
    return idx;
  }
  const api = { norm, sim, Session, buildIndex };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.TEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
