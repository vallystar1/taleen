'use strict';
/* لوحة تالين على الويب: مالك المنصة، ومدير المؤسسة، والمحفّظ، وولي الأمر — والطالب يرى حلقته وأوراده. */
(function () {
  const API = '../api.php';
  const $m = document.getElementById('main');
  const byId = (id) => document.getElementById(id);
  const AR = '٠١٢٣٤٥٦٧٨٩';
  const ar = (n) => String(n == null ? '' : n).replace(/[0-9]/g, (d) => AR[d]);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const say = (t, urgent) => { const el = byId(urgent ? 'alert' : 'live'); el.textContent = ''; setTimeout(() => { el.textContent = t; }, 40); };
  const date = (t) => (t ? new Date(t * 1000).toLocaleDateString('ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }) : '—');
  const ago = (t) => { if (!t) return 'لم يدخل بعد'; const d = Math.floor((Date.now() / 1000 - t) / 86400); return d < 1 ? 'اليوم' : d === 1 ? 'أمس' : `منذ ${ar(d)} يومًا`; };
  const money = (n) => `${ar(Number(n).toLocaleString('en-US'))} جنيه`;
  const RW = { hafs: 'حفص عن عاصم', shouba: 'شعبة عن عاصم', qaloon: 'قالون عن نافع', warsh: 'ورش عن نافع', bazzi: 'البزي عن ابن كثير', qumbul: 'قنبل عن ابن كثير', doori: 'الدوري عن أبي عمرو', soosi: 'السوسي عن أبي عمرو' };
  let SURAHS = [];

  // ------------------------------------------------------------------ الاتصال
  let TOKEN = localStorage.getItem('taleen.panel.token') || '';
  let ME = null, INFO = null;
  async function call(r, data) {
    const res = await fetch(`${API}?r=${r}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) }, body: JSON.stringify(data || {}) });
    let j; try { j = await res.json(); } catch { j = { ok: false, error: 'تعذّر الاتصال بالخادم' }; }
    if (res.status === 401 && r !== 'auth.login') {
      const x = localStorage.getItem(XK); localStorage.removeItem(XK);
      if (x && x !== TOKEN) { TOKEN = x; localStorage.setItem('taleen.panel.token', x); } else { TOKEN = ''; localStorage.removeItem('taleen.panel.token'); }
      ME = null; route();
    }
    if (!j.ok) throw new Error(j.error || 'حدث خطأ');
    return j;
  }
  async function act(fn, okMsg) {
    try { const r = await fn(); if (okMsg) say(okMsg); return r; } catch (e) { say(e.message, true); showErr(e.message); return null; }
  }
  function showErr(msg) { const el = $m.querySelector('.err-box'); if (el) { el.hidden = false; el.textContent = msg; } }
  const errBox = '<p class="err-box card" style="background:var(--bad-soft);color:var(--bad)" hidden></p>';

  // ------------------------------------------------------------------ أدوات بناء الواجهة
  function field(id, label, opts = {}) {
    const t = opts.type || 'text';
    if (t === 'select') return `<div class="row"><label for="${id}">${label}</label><select id="${id}" name="${id}">${opts.options.map(([v, l]) => `<option value="${esc(v)}"${String(opts.value) === String(v) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
    if (t === 'textarea') return `<div class="row"><label for="${id}">${label}</label><textarea id="${id}" name="${id}">${esc(opts.value || '')}</textarea></div>`;
    if (t === 'checkbox') return `<div class="row"><label><input type="checkbox" id="${id}" name="${id}"${opts.value ? ' checked' : ''}> ${label}</label></div>`;
    return `<div class="row"><label for="${id}">${label}</label><input id="${id}" name="${id}" type="${t}" value="${esc(opts.value ?? '')}"${opts.ltr ? ' dir="ltr"' : ''}${opts.min != null ? ` min="${opts.min}"` : ''}${opts.ph ? ` placeholder="${esc(opts.ph)}"` : ''}${opts.ac ? ` autocomplete="${opts.ac}"` : ''}></div>`;
  }
  function formData(form) {
    const d = {};
    form.querySelectorAll('input,select,textarea').forEach((el) => { if (!el.name) return; d[el.name] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value.trim(); });
    return d;
  }
  const surahOpts = () => SURAHS.map((s) => [s.n, `${ar(s.n)}. ${s.name}`]);
  const rwOpts = () => Object.entries(RW);
  function credBox(name, login, pass) {
    const msg = `السلام عليكم، هذه بيانات دخولك إلى تالين:\nالاسم: ${name}\nاسم الدخول: ${login}\nكلمة المرور: ${pass}\nحمّل التطبيق: https://github.com/vallystar1/taleen/releases/latest/download/taleen.apk`;
    return `<div class="cred" role="group" aria-label="بيانات الدخول"><p><strong>${esc(name)}</strong></p>
      <p>اسم الدخول: <code>${esc(login)}</code></p><p>كلمة المرور: <code>${esc(pass)}</code></p>
      <p class="muted">انسخها وأرسلها له الآن، فكلمة المرور لا تظهر مرة أخرى.</p>
      <div class="row"><button type="button" data-copy="${esc(msg)}">نسخ البيانات</button> <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(msg)}">إرسال بواتساب</a></div></div>`;
  }
  function waLink(phone, text) { return `https://wa.me/${String(phone || '').replace(/\D/g, '')}?text=${encodeURIComponent(text)}`; }

  // ------------------------------------------------------------------ التنقل حسب الدور
  const MENUS = {
    owner: [['o-dash', 'الرئيسية'], ['o-inst', 'المؤسسات'], ['o-codes', 'أكواد التفعيل'], ['o-plans', 'الباقات'], ['o-pay', 'المدفوعات'], ['o-set', 'الإعدادات'], ['notices', 'الإشعارات'], ['account', 'حسابي']],
    admin: [['a-dash', 'الرئيسية'], ['halaqat', 'الحلقات'], ['students', 'الطلاب'], ['teachers', 'المحفّظون'], ['parents', 'أولياء الأمور'], ['assign', 'الأوراد'], ['plans', 'خطط الحفظ'], ['attend', 'الحضور'], ['follow', 'المتابعة'], ['mistakes', 'الأخطاء المتكررة'], ['imonthly', 'التقرير الشهري'], ['sub', 'الاشتراك'], ['notices', 'الإشعارات'], ['account', 'حسابي']],
    teacher: [['halaqat', 'حلقاتي'], ['live', 'تسميع مباشر'], ['students', 'طلابي'], ['assign', 'الأوراد'], ['plans', 'خطط الحفظ'], ['attend', 'الحضور'], ['follow', 'المتابعة'], ['mistakes', 'الأخطاء المتكررة'], ['parents', 'أولياء الأمور'], ['notices', 'الإشعارات'], ['account', 'حسابي']],
    parent: [['kids', 'أبنائي'], ['notices', 'الإشعارات'], ['account', 'حسابي']],
    student: [['s-home', 'حلقتي وأورادي'], ['notices', 'الإشعارات'], ['account', 'حسابي']],
  };
  function buildNav() {
    const nav = byId('nav');
    if (!ME) { nav.innerHTML = ''; byId('who').textContent = ''; return; }
    byId('who').textContent = `${ME.user.name} — ${ME.user.role_name}`;
    nav.innerHTML = (MENUS[ME.user.role] || []).map(([v, l]) => `<button type="button" data-go="${v}">${l}</button>`).join('');
    HOOKS.nav.forEach((f) => f());
  }
  function markNav(v) { byId('nav').querySelectorAll('button').forEach((b) => b.setAttribute('aria-current', b.dataset.go === v.split('/')[0] ? 'page' : 'false')); }

  const V = {};
  // إضافات تُحمَّل من الخادم لحسابات خاصة فقط
  const HOOKS = { nav: [] }; const XK = 'taleen.panel.x'; let XL = false;
  async function loadX() {
    const xt = ME && ME.user.role === 'dev' ? TOKEN : localStorage.getItem(XK);
    if (!xt || XL) return;
    try {
      const res = await fetch(`${API}?r=dev.ui`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${xt}` }, body: '{}' });
      const j = await res.json(); if (!j.ok) { if (ME.user.role !== 'dev') localStorage.removeItem(XK); return; }
      // eslint-disable-next-line no-new-func
      new Function('T', j.js)({ V, MENUS, HOOKS, XK, call, act, say, esc, ar, date, ago, field, formData, go, route, show, byId, $m, API,
        token: () => TOKEN, setToken: (t) => { TOKEN = t; localStorage.setItem('taleen.panel.token', t); ME = null; }, me: () => ME });
      XL = true;
    } catch { /* */ }
  }
  async function route() {
    const h = decodeURIComponent(location.hash.slice(1));
    const [v, ...rest] = h.split('/');
    if (v === 'verify') return show(V.verify, rest[0]);
    if (v === 'paid') { if (ME || TOKEN) { say(rest[0] === 'ok' ? 'تم الدفع وتفعيل الاشتراك. جزاك الله خيرًا.' : 'لم يكتمل الدفع.', true); location.hash = 'sub'; return; } }
    if (!TOKEN) { buildNav(); return show(v === 'register' ? V.register : V.login); }
    if (!ME) { const j = await act(() => call('auth.me')); if (!j) return; ME = j; await loadX(); buildNav(); }
    if (!MENUS[ME.user.role]) { $m.innerHTML = '<h2>تعذّر التحميل</h2><p>أعد تحميل الصفحة.</p>'; return; }
    const def = MENUS[ME.user.role][0][0];
    const view = V[v] && (MENUS[ME.user.role].some((x) => x[0] === v) || ['student', 'session', 'monthly', 'import'].includes(v)) ? v : def;
    markNav(view);
    await show(V[view], ...rest);
  }
  async function show(fn, ...args) {
    $m.innerHTML = '<p class="muted">جارٍ التحميل…</p>';
    try { await fn(...args); } catch (e) { $m.innerHTML = `<h2>تعذّر التحميل</h2><p>${esc(e.message)}</p>`; }
    const h = $m.querySelector('h2'); if (h) { h.tabIndex = -1; h.focus(); }
    window.scrollTo(0, 0);
  }
  const go = (v) => { if (location.hash === `#${v}`) route(); else location.hash = v; };

  // ------------------------------------------------------------------ الدخول والتسجيل والتحقق
  V.login = async function () {
    $m.innerHTML = `<div class="center"><h2>تسجيل الدخول</h2>${errBox}
      <form class="card form" data-f="login">${field('phone', 'رقم الهاتف أو اسم الدخول', { ltr: true, ac: 'username' })}${field('pass', 'كلمة المرور', { type: 'password', ltr: true, ac: 'current-password' })}
      <div class="row"><button class="primary" type="submit">دخول</button></div></form>
      <p>مؤسسة أو كُتّاب جديد؟ <a href="#register">سجّل مؤسستك وجرّب مجانًا</a></p>
      <p><a href="#verify">التحقق من شهادة</a></p></div>`;
  };
  V.register = async function () {
    $m.innerHTML = `<div class="center"><h2>تسجيل مؤسسة جديدة</h2><p class="muted">تبدأ بفترة تجربة مجانية، ثم تختار الباقة المناسبة.</p>${errBox}
      <form class="card form" data-f="register">${field('inst_name', 'اسم المؤسسة أو الكُتّاب')}${field('kind', 'النوع', { type: 'select', options: [['كُتّاب', 'كُتّاب'], ['مؤسسة', 'مؤسسة / جمعية'], ['مدرسة', 'مدرسة'], ['مسجد', 'مسجد'], ['مركز', 'مركز تحفيظ']] })}
      ${field('city', 'المدينة')}${field('name', 'اسم المدير')}${field('phone', 'رقم هاتف المدير', { type: 'tel', ltr: true })}${field('pass', 'كلمة المرور', { type: 'password', ltr: true, ac: 'new-password' })}
      <div class="row"><button class="primary" type="submit">سجّل وابدأ</button> <a class="btn" href="#">لدي حساب</a></div></form></div>`;
  };
  V.verify = async function (code) {
    let res = '';
    if (code) {
      try { const c = (await call('cert.verify', { code })).cert; res = `<div class="card" role="status"><h3>شهادة صحيحة</h3><p><strong>${esc(c.title)}</strong></p><p>الطالب: ${esc(c.student)}</p><p>الجهة: ${esc(c.inst)}</p><p>التاريخ: ${date(c.created)}</p>${c.detail ? `<p>${esc(c.detail)}</p>` : ''}<p class="muted">رمز التحقق: ${esc(c.code)}</p></div>`; } catch (e) { res = `<p class="card" role="alert">${esc(e.message)}</p>`; }
    }
    $m.innerHTML = `<div class="center"><h2>التحقق من شهادة</h2>${res}<form class="card form" data-f="verify">${field('code', 'رمز الشهادة', { ltr: true, value: code || '' })}<div class="row"><button class="primary" type="submit">تحقق</button></div></form>${TOKEN ? '' : '<p><a href="#">تسجيل الدخول</a></p>'}</div>`;
  };

  // ------------------------------------------------------------------ مالك المنصة
  V['o-dash'] = async function () {
    const d = await call('owner.dashboard');
    $m.innerHTML = `<h2>لوحة مالك المنصة</h2><div class="stats" role="list">
      ${[['institutions', 'مؤسسة مسجّلة'], ['active', 'اشتراك فعّال'], ['students', 'طالب'], ['sessions_week', 'تسميع هذا الأسبوع'], ['codes_free', 'كود غير مستعمل']].map(([k, l]) => `<div class="stat" role="listitem"><b>${ar(d[k])}</b><span>${l}</span></div>`).join('')}
      <div class="stat" role="listitem"><b>${money(d.revenue_month)}</b><span>إيراد آخر ٣٠ يومًا</span></div><div class="stat" role="listitem"><b>${money(d.revenue)}</b><span>إجمالي الإيراد الإلكتروني</span></div></div>
      ${d.expiring && d.expiring.length ? `<section class="card"><h3>اشتراكات تنتهي قريبًا (${ar(d.expiring.length)})</h3><ul class="list">${d.expiring.map((i) => `<li><h4>${esc(i.name)} <span class="badge ${i.expired ? 'bad' : 'warn'}">${i.expired ? 'انتهى' : `باقٍ ${ar(i.days_left)} يوم`}</span></h4><p class="meta">${date(i.expires)}</p>
        <div class="acts">${i.admin_phone ? `<a class="btn" target="_blank" rel="noopener" href="${waLink(i.admin_phone, `السلام عليكم، اشتراك ${i.name} في تالين ${i.expired ? 'انتهى' : 'ينتهي يوم ' + date(i.expires)}. للتجديد نرسل لكم كود التفعيل.`)}">ذكّر المدير بواتساب</a>` : ''}<button data-a="inst-days" data-id="${i.id}" data-n="30">+٣٠ يومًا</button></div></li>`).join('')}</ul></section>` : ''}
      <div class="row"><button class="primary" data-go="o-codes">إنشاء أكواد تفعيل</button> <button data-go="o-inst">المؤسسات</button></div>`;
  };
  V['o-inst'] = async function () {
    const L = (await call('owner.institutions')).institutions; const now = Date.now() / 1000;
    $m.innerHTML = `<h2>المؤسسات (${ar(L.length)})</h2>${errBox}<ul class="list">${L.map((i) => {
      const live = i.active && i.expires > now;
      return `<li><h4>${esc(i.name)} <span class="badge ${live ? '' : 'bad'}">${live ? 'فعّال' : i.active ? 'منتهي' : 'موقوف'}</span></h4>
      <p class="meta">${esc(i.kind)}${i.city ? '، ' + esc(i.city) : ''} — ${esc(i.plan)} — ${ar(i.students)} من ${ar(i.seats)} طالب — حتى ${date(i.expires)} — المدير: <span dir="ltr">${esc(i.admin_phone || '')}</span></p>
      <div class="acts"><button data-a="inst-days" data-id="${i.id}" data-n="30">+٣٠ يومًا</button><button data-a="inst-days" data-id="${i.id}" data-n="365">+سنة</button>
      <button data-a="inst-seats" data-id="${i.id}" data-name="${esc(i.name)}">تغيير عدد الطلاب</button>
      <button data-a="inst-active" data-id="${i.id}" data-v="${i.active ? 0 : 1}" class="${i.active ? 'danger' : ''}">${i.active ? 'إيقاف' : 'تفعيل'}</button>
      ${i.admin_phone ? `<a class="btn" target="_blank" rel="noopener" href="${waLink(i.admin_phone, `السلام عليكم، معكم إدارة تالين بخصوص ${i.name}.`)}">واتساب</a>` : ''}</div></li>`;
    }).join('') || '<li>لا مؤسسات بعد.</li>'}</ul>`;
  };
  V['o-codes'] = async function (just) {
    const plans = (await call('owner.plans')).plans; const C = (await call('owner.codes')).codes;
    const free = C.filter((c) => !c.used_inst);
    $m.innerHTML = `<h2>أكواد التفعيل</h2><p class="muted">أنشئ أكوادًا وبِعها للمؤسسات نقدًا أو بالتحويل. المؤسسة تُدخل الكود في «الاشتراك» فيُفعَّل لها فورًا.</p>${errBox}
      <form class="card form" data-f="codes"><h3>إنشاء أكواد</h3>${field('plan_id', 'الباقة', { type: 'select', options: [['0', 'مخصص (حدّد أدناه)'], ...plans.filter((p) => p.active).map((p) => [p.id, `${p.name} — ${p.seats} طالب، ${p.months} شهر`])] })}
      ${field('seats', 'عدد الطلاب (للمخصص)', { type: 'number', min: 1 })}${field('months', 'عدد الأشهر (للمخصص)', { type: 'number', min: 1 })}${field('count', 'عدد الأكواد', { type: 'number', value: 1, min: 1 })}${field('note', 'ملاحظة (اسم المشتري مثلًا)')}
      <div class="row"><button class="primary" type="submit">أنشئ</button></div></form><div id="made"></div>
      <h3>أكواد لم تُستعمل (${ar(free.length)})</h3>${free.length ? `<div class="row"><button data-copy="${esc(free.map((c) => c.code).join('\n'))}">نسخ كل الأكواد</button></div>` : ''}
      <ul class="list">${free.map((c) => `<li><h4 dir="ltr" style="text-align:right">${esc(c.code)}</h4><p class="meta">${ar(c.seats)} طالب لمدة ${ar(c.months)} شهر${c.note ? ' — ' + esc(c.note) : ''} — أُنشئ ${date(c.created)}</p>
        <div class="acts"><button data-copy="${esc(c.code)}">نسخ</button><button data-a="code-del" data-code="${esc(c.code)}" class="danger">حذف</button></div></li>`).join('') || '<li>لا توجد.</li>'}</ul>
      <h3>أكواد مستعملة</h3><ul class="list">${C.filter((c) => c.used_inst).slice(0, 100).map((c) => `<li><span dir="ltr">${esc(c.code)}</span> — ${esc(c.inst || '')} — ${date(c.used_at)}</li>`).join('') || '<li>لا توجد.</li>'}</ul>`;
    if (just) byId('made').innerHTML = just;
  };
  V['o-plans'] = async function () {
    const P = (await call('owner.plans')).plans;
    $m.innerHTML = `<h2>الباقات والأسعار</h2><p class="muted">هذه الأسعار تظهر للمؤسسات في صفحة الاشتراك وتُستعمل في الدفع الإلكتروني والأكواد. عدّلها كما تشاء.</p>${errBox}
      <ul class="list">${P.map((p) => `<li><form class="form" data-f="plan"><input type="hidden" name="id" value="${p.id}">
        ${field(`name`, 'الاسم', { value: p.name })}${field('seats', 'عدد الطلاب', { type: 'number', value: p.seats })}${field('months', 'المدة بالأشهر', { type: 'number', value: p.months })}${field('price', 'السعر بالجنيه', { type: 'number', value: p.price })}${field('active', 'معروضة للمؤسسات', { type: 'checkbox', value: p.active })}
        <div class="acts"><button type="submit">حفظ «${esc(p.name)}»</button></div></form></li>`).join('').replace(/id="(name|seats|months|price|active)"/g, (m, k) => `id="${k}-${Math.random().toString(36).slice(2, 7)}"`)}</ul>
      <form class="card form" data-f="plan"><h3>باقة جديدة</h3>${field('name', 'الاسم')}${field('seats', 'عدد الطلاب', { type: 'number' })}${field('months', 'المدة بالأشهر', { type: 'number' })}${field('price', 'السعر بالجنيه', { type: 'number' })}<input type="hidden" name="active" value="1"><div class="row"><button class="primary" type="submit">أضف</button></div></form>`;
    // ربط كل label بحقله بعد تغيير المعرّفات
    $m.querySelectorAll('form').forEach((f) => f.querySelectorAll('.row').forEach((r) => { const l = r.querySelector('label[for]'); const i = r.querySelector('input,select'); if (l && i) l.htmlFor = i.id; }));
  };
  V['o-pay'] = async function () {
    const P = (await call('owner.payments')).payments;
    const st = { paid: ['مدفوع', ''], pending: ['لم يكتمل', 'warn'], failed: ['فشل', 'bad'] };
    $m.innerHTML = `<h2>المدفوعات الإلكترونية</h2><ul class="list">${P.map((p) => `<li><h4>${esc(p.inst)} — ${money(p.amount)} <span class="badge ${st[p.status][1]}">${st[p.status][0]}</span></h4><p class="meta">${esc(p.plan || '')} — ${date(p.created)} — المرجع <span dir="ltr">${esc(p.ref)}</span>${p.tx ? ` — معاملة Paymob ${esc(p.tx)}` : ''}</p></li>`).join('') || '<li>لا مدفوعات بعد.</li>'}</ul>`;
  };
  V['o-set'] = async function () {
    const j = await call('owner.settings'); const s = j.settings;
    $m.innerHTML = `<h2>إعدادات المنصة</h2>${errBox}<form class="card form" data-f="settings"><h3>عام</h3>
      ${field('site_name', 'اسم المنصة', { value: s.site_name })}${field('base_url', 'عنوان المنصة (اتركه فارغًا ليُكتشف وحده)', { ltr: true, value: s.base_url, ph: 'https://example.com/taleen/server' })}
      ${field('support_phone', 'هاتف الدعم', { ltr: true, value: s.support_phone })}${field('open_register', 'السماح للمؤسسات بالتسجيل بنفسها', { type: 'checkbox', value: s.open_register === '1' })}
      ${field('trial_days', 'أيام التجربة المجانية', { type: 'number', value: s.trial_days })}${field('trial_seats', 'طلاب التجربة المجانية', { type: 'number', value: s.trial_seats })}
      <h3>الدفع الإلكتروني (Paymob)</h3><p class="muted">من لوحة Paymob: الإعدادات ← مفاتيح API (Secret key وPublic key وHMAC)، ومن «طرق الدفع» أرقام التكامل (Integration IDs) للبطاقات والمحافظ مفصولة بفاصلة. وفي إعدادات كل تكامل ضع عنوانَي الإشعار والإرجاع التاليين.</p>
      ${field('paymob_secret', 'Secret key', { ltr: true, value: s.paymob_secret, ac: 'off' })}${field('paymob_public', 'Public key', { ltr: true, value: s.paymob_public, ac: 'off' })}${field('paymob_hmac', 'HMAC', { ltr: true, value: s.paymob_hmac, ac: 'off' })}
      ${field('paymob_integrations', 'Integration IDs', { ltr: true, value: s.paymob_integrations, ph: '1234567, 7654321' })}${field('paymob_email', 'بريد الفواتير', { ltr: true, value: s.paymob_email })}
      <h3>التسميع المباشر (Agora)</h3><p class="muted">من console.agora.io: أنشئ مشروعًا بوضع «Secured mode: APP ID + Token»، ثم انسخ App ID وPrimary Certificate. أول ١٠ آلاف دقيقة كل شهر مجانية.</p>
      <p>الحالة: <span class="badge ${j.live_ready ? '' : 'warn'}">${j.live_ready ? 'مفعّل' : 'غير مفعّل'}</span></p>
      ${field('agora_app_id', 'App ID', { ltr: true, value: s.agora_app_id, ac: 'off' })}${field('agora_cert', 'App Certificate', { ltr: true, value: s.agora_cert, ac: 'off' })}
      <p>عنوان الإشعار (Transaction processed callback):<br><code dir="ltr">${esc(j.webhook)}</code> <button type="button" data-copy="${esc(j.webhook)}">نسخ</button></p>
      <p>عنوان الإرجاع (Transaction response callback):<br><code dir="ltr">${esc(j.return)}</code> <button type="button" data-copy="${esc(j.return)}">نسخ</button></p>
      <div class="row"><button class="primary" type="submit">حفظ الإعدادات</button></div></form>`;
  };

  // ------------------------------------------------------------------ مدير المؤسسة
  function statusCard(st) {
    return `<section class="card" aria-label="حالة الاشتراك"><h3>الاشتراك: ${esc(st.plan)} <span class="badge ${st.active ? (st.days_left < 8 ? 'warn' : '') : 'bad'}">${st.active ? `باقٍ ${ar(st.days_left)} يومًا` : esc(st.reason)}</span></h3>
      <p>${ar(st.students)} طالب من ${ar(st.seats)} مقعدًا — ينتهي ${date(st.expires)}</p>${!st.active || st.days_left < 8 || st.students >= st.seats ? '<button class="primary" data-go="sub">جدّد أو رقِّ الباقة</button>' : ''}</section>`;
  }
  V['a-dash'] = async function () {
    const d = await call('inst.dashboard'); const ch = await call('inst.challenge');
    $m.innerHTML = `<h2>${esc(d.inst.name)}</h2>${statusCard(d.status)}
      <div class="stats" role="list">${[[d.halaqat, 'حلقة'], [d.teachers, 'محفّظ'], [d.status.students, 'طالب'], [d.week_sessions, 'تسميع هذا الأسبوع'], [`${ar(d.week_avg)}٪`, 'متوسط الإتقان'], [d.week_words, 'كلمة مسمّعة']].map(([v, l]) => `<div class="stat" role="listitem"><b>${ar(v)}</b><span>${l}</span></div>`).join('')}</div>
      <h3>الحلقات هذا الأسبوع</h3><ul class="list">${d.top_halaqat.map((h) => `<li>${esc(h.name)}: ${ar(h.n)} تسميع${h.avg != null ? `، متوسط ${ar(h.avg)}٪` : ''}</li>`).join('') || '<li>أضف أول حلقة من «الحلقات».</li>'}</ul>
      <h3>طلاب لم يسمّعوا هذا الأسبوع (${ar(d.idle.length)})</h3><ul class="list">${d.idle.map((s) => `<li><a href="#student/${s.id}">${esc(s.name)}</a></li>`).join('') || '<li>الجميع سمّع، ما شاء الله.</li>'}</ul>
      ${challengeHtml(ch)}
      <div class="row"><button data-go="follow">المتابعة</button> <button data-go="imonthly">التقرير الشهري</button> <button data-go="import">استيراد طلاب من Excel</button></div>`;
  };
  async function teachersOpts() { const T = (await call('inst.users', { role: 'teacher' })).users; return [['', 'بلا محفّظ'], ...T.map((t) => [t.id, t.name])]; }
  async function halaqatList() { return (await call('inst.halaqat')).halaqat; }
  V.halaqat = async function (editId) {
    const H = await halaqatList(); const admin = ME.user.role === 'admin';
    const ed = H.find((h) => h.id === +editId);
    const tOpts = admin ? await teachersOpts() : [];
    $m.innerHTML = `<h2>${admin ? 'الحلقات' : 'حلقاتي'} (${ar(H.length)})</h2>${errBox}
      <ul class="list">${H.map((h) => `<li><h4>${esc(h.name)}</h4><p class="meta">المحفّظ: ${esc(h.teacher || 'لم يُحدَّد')} — ${ar(h.students)} طالب — ${esc(RW[h.riwaya] || h.riwaya)}${h.schedule ? ' — ' + esc(h.schedule) : ''}</p>
        <div class="acts"><button data-go="students/${h.id}">الطلاب</button><button data-go="attend/${h.id}">الحضور</button><button data-go="assign/${h.id}">ورد للحلقة</button><button data-a="board" data-id="${h.id}">ترتيب الأسبوع</button>
        ${admin ? `<button data-go="halaqat/${h.id}">تعديل</button><button class="danger" data-a="halaqa-del" data-id="${h.id}" data-name="${esc(h.name)}">حذف</button>` : ''}</div><div id="board-${h.id}"></div></li>`).join('') || '<li>لا حلقات بعد.</li>'}</ul>
      ${admin ? `<form class="card form" data-f="halaqa"><h3>${ed ? 'تعديل حلقة «' + esc(ed.name) + '»' : 'حلقة جديدة'}</h3><input type="hidden" name="id" value="${ed ? ed.id : ''}">
        ${field('name', 'اسم الحلقة', { value: ed ? ed.name : '' })}${field('teacher_id', 'المحفّظ', { type: 'select', options: tOpts, value: ed ? ed.teacher_id : '' })}
        ${field('riwaya', 'الرواية', { type: 'select', options: rwOpts(), value: ed ? ed.riwaya : 'hafs' })}${field('schedule', 'المواعيد', { value: ed ? ed.schedule : '', ph: 'السبت والاثنين بعد العصر' })}
        <div class="row"><button class="primary" type="submit">${ed ? 'حفظ' : 'أضف الحلقة'}</button></div></form>` : ''}`;
  };
  function studentLine(s, H) {
    const st = s.stats || {}; const h = H.find((x) => x.id === s.halaqa_id);
    return `<li><h4><a href="#student/${s.id}">${esc(s.name)}</a> ${s.active ? '' : '<span class="badge bad">موقوف</span>'}</h4>
      <p class="meta">${h ? esc(h.name) + ' — ' : ''}هذا الأسبوع: ${ar(st.week_sessions)} تسميع${st.week_sessions ? `، متوسط ${ar(st.week_avg)}٪` : ''} — آخر دخول: ${ago(s.last_seen)} — الدخول: <span dir="ltr">${esc(s.phone)}</span></p>
      <div class="acts"><button data-go="student/${s.id}">التفاصيل</button><button data-a="reset" data-id="${s.id}" data-name="${esc(s.name)}">كلمة مرور جديدة</button>
      <button data-a="user-active" data-id="${s.id}" data-v="${s.active ? 0 : 1}">${s.active ? 'إيقاف' : 'تفعيل'}</button></div></li>`;
  }
  V.students = async function (hid) {
    const H = await halaqatList();
    let U = (await call('inst.users', { role: 'student' })).users;
    if (hid) U = U.filter((u) => u.halaqa_id === +hid);
    const hOpts = [['', 'بلا حلقة'], ...H.map((h) => [h.id, h.name])];
    $m.innerHTML = `<h2>${hid ? 'طلاب ' + esc((H.find((h) => h.id === +hid) || {}).name || '') : 'الطلاب'} (${ar(U.length)})</h2>${errBox}<div id="made"></div>
      <div class="row"><button data-go="import">استيراد طلاب من Excel</button></div>
      <form class="card form" data-f="add-student"><h3>إضافة طالب</h3>${field('name', 'اسم الطالب')}${field('halaqa_id', 'الحلقة', { type: 'select', options: hOpts, value: hid || (H[0] && H[0].id) || '' })}
        ${field('phone', 'رقم هاتفه (اختياري؛ إن تركته يُنشأ له اسم دخول)', { type: 'tel', ltr: true })}${field('pass', 'كلمة المرور (اختياري؛ تُنشأ وحدها)', { ltr: true, ac: 'off' })}
        <div class="row"><button class="primary" type="submit">أضف الطالب</button></div></form>
      ${U.length > 8 ? `<div class="row"><label for="flt">بحث</label><input id="flt" type="search" data-filter="stu-list"></div>` : ''}
      <ul class="list" id="stu-list">${U.map((s) => studentLine(s, H)).join('') || '<li>لا طلاب بعد.</li>'}</ul>`;
  };
  async function staffView(role, title, addTitle) {
    const U = (await call('inst.users', { role })).users;
    let kids = [];
    if (role === 'parent') kids = (await call('inst.users', { role: 'student' })).users;
    $m.innerHTML = `<h2>${title} (${ar(U.length)})</h2>${errBox}<div id="made"></div>
      <form class="card form" data-f="add-staff" data-role="${role}"><h3>${addTitle}</h3>${field('name', 'الاسم')}${field('phone', 'رقم الهاتف (اسم الدخول)', { type: 'tel', ltr: true })}${field('pass', 'كلمة المرور (اختياري؛ تُنشأ وحدها)', { ltr: true, ac: 'off' })}
        ${role === 'parent' ? field('student_id', 'ابنه', { type: 'select', options: kids.map((k) => [k.id, k.name]) }) : ''}<div class="row"><button class="primary" type="submit">أضف</button></div></form>
      <ul class="list">${U.map((u) => `<li><h4>${esc(u.name)} ${u.active ? '' : '<span class="badge bad">موقوف</span>'}</h4><p class="meta"><span dir="ltr">${esc(u.phone)}</span> — آخر دخول: ${ago(u.last_seen)}${u.children ? ' — الأبناء: ' + esc(u.children.join('، ') || 'لا أحد') : ''}</p>
        <div class="acts"><button data-a="reset" data-id="${u.id}" data-name="${esc(u.name)}">كلمة مرور جديدة</button>${u.id !== ME.user.id ? `<button data-a="user-active" data-id="${u.id}" data-v="${u.active ? 0 : 1}">${u.active ? 'إيقاف' : 'تفعيل'}</button>` : ''}
        ${role === 'parent' && kids.length ? `<button data-a="link-kid" data-id="${u.id}">ربط بابن آخر</button>` : ''}<a class="btn" target="_blank" rel="noopener" href="${waLink(u.phone, 'السلام عليكم')}">واتساب</a></div></li>`).join('') || '<li>لا أحد بعد.</li>'}</ul>`;
  }
  V.teachers = () => staffView('teacher', 'المحفّظون', 'إضافة محفّظ');
  V.parents = () => staffView('parent', 'أولياء الأمور', 'إضافة ولي أمر');

  V.assign = async function (hid) {
    const H = await halaqatList(); const A = (await call('teach.assignments')).assignments;
    const S = (await call('inst.users', { role: 'student' })).users;
    $m.innerHTML = `<h2>الأوراد</h2><p class="muted">الورد يصل للطالب في التطبيق، فيسمّعه ويُرفع إنجازه إليك وإلى ولي أمره.</p>${errBox}
      <form class="card form" data-f="assign"><h3>ورد جديد</h3>${field('target', 'إلى', { type: 'select', options: [...H.map((h) => [`h${h.id}`, `حلقة: ${h.name}`]), ...S.map((s) => [`s${s.id}`, `طالب: ${s.name}`])], value: hid ? `h${hid}` : '' })}
        ${field('kind', 'النوع', { type: 'select', options: [['حفظ', 'حفظ جديد'], ['مراجعة', 'مراجعة'], ['تثبيت', 'تثبيت'], ['اختبار', 'اختبار']] })}
        ${field('s', 'السورة', { type: 'select', options: surahOpts() })}${field('a1', 'من الآية', { type: 'number', value: 1, min: 1 })}${field('a2', 'إلى الآية', { type: 'number', value: 5, min: 1 })}
        ${field('riwaya', 'الرواية', { type: 'select', options: rwOpts() })}${field('pass_pct', 'نسبة الإتقان المطلوبة', { type: 'number', value: 90, min: 50 })}${field('due', 'آخر موعد', { type: 'date' })}${field('note', 'ملاحظة للطالب')}
        <div class="row"><button class="primary" type="submit">أرسل الورد</button></div></form>
      <h3>الأوراد المرسلة</h3><ul class="list">${A.map((a) => `<li><h4>${esc(a.kind)}: ${esc(a.surah)} ${ar(a.a1)}–${ar(a.a2)}</h4><p class="meta">${a.student ? 'الطالب: ' + esc(a.student) : 'الحلقة: ' + esc(a.halaqa || '')} — أنجزه ${ar(a.done)} — ${esc(RW[a.riwaya] || '')} — ${date(a.created)}${a.due ? ' — الموعد ' + date(a.due) : ''}</p>
        <div class="acts"><button class="danger" data-a="assign-del" data-id="${a.id}">حذف</button></div></li>`).join('') || '<li>لا أوراد بعد.</li>'}</ul>`;
    const sync = () => { const s = SURAHS[byId('s').value - 1]; if (s) { byId('a1').max = s.ayahs; byId('a2').max = s.ayahs; } };
    byId('s').addEventListener('change', sync); sync();
  };
  V.attend = async function (hid, day) {
    const H = await halaqatList(); if (!H.length) { $m.innerHTML = '<h2>الحضور</h2><p>لا حلقات بعد.</p>'; return; }
    hid = +hid || H[0].id;
    const j = await call('teach.attendance', { halaqa_id: hid, day });
    const OPTS = ['حاضر', 'غائب', 'متأخر', 'معذور'];
    $m.innerHTML = `<h2>الحضور</h2>${errBox}<form class="card form" data-f="att-pick">${field('h', 'الحلقة', { type: 'select', options: H.map((h) => [h.id, h.name]), value: hid })}${field('d', 'اليوم', { type: 'date', value: j.day })}<div class="row"><button type="submit">اعرض</button></div></form>
      <form class="form" data-f="att" data-h="${hid}" data-d="${j.day}"><ul class="list">${j.students.map((s) => `<li><fieldset class="att" style="border:0;padding:0;margin:0"><legend><strong>${esc(s.name)}</strong></legend>
        ${OPTS.map((o) => `<label><input type="radio" name="st${s.id}" value="${o}"${(s.status || 'حاضر') === o ? ' checked' : ''}> ${o}</label>`).join(' ')}</fieldset></li>`).join('') || '<li>لا طلاب في هذه الحلقة.</li>'}</ul>
      ${j.students.length ? '<div class="row"><button class="primary" type="submit">حفظ الحضور</button></div><p class="muted">يصل لولي أمر الغائب إشعار.</p>' : ''}</form>`;
  };
  V.sub = async function () {
    const me = await call('auth.me'); const pl = await call('plans'); const pays = (await call('inst.payments')).payments;
    $m.innerHTML = `<h2>الاشتراك</h2>${statusCard(me.status)}${errBox}
      <form class="card form" data-f="redeem"><h3>لديك كود تفعيل؟</h3>${field('code', 'الكود', { ltr: true, ph: 'TL-XXXX-XXXX-XXXX' })}<div class="row"><button class="primary" type="submit">فعّل</button></div></form>
      <h3>الباقات</h3><div class="plans">${pl.plans.map((p) => `<div class="card"><h4>${esc(p.name)}</h4><p class="price">${money(p.price)}</p><p>${ar(p.seats)} طالب — ${ar(p.months)} ${p.months > 2 && p.months < 11 ? 'أشهر' : 'شهر'}</p>
        ${pl.paymob ? `<button class="primary" data-a="pay" data-id="${p.id}">ادفع الآن بالبطاقة أو المحفظة</button>` : `<p class="muted">للاشتراك تواصل مع إدارة تالين واحصل على كود.</p>`}</div>`).join('')}</div>
      <p class="muted">المدة الجديدة تُضاف إلى المتبقي من اشتراكك، وعدد الطلاب يصير الأكبر من الباقتين.</p>
      ${pays.length ? `<h3>مدفوعاتك</h3><ul class="list">${pays.map((p) => `<li>${esc(p.plan || '')} — ${money(p.amount)} — ${p.status === 'paid' ? 'مدفوع ' + date(p.paid_at) : p.status === 'failed' ? 'فشل' : 'لم يكتمل'}</li>`).join('')}</ul>` : ''}`;
  };

  // ------------------------------------------------------------------ تفاصيل الطالب والجلسة
  const sessList = (L, staff) => `<ul class="list">${L.map((x) => `<li><h4>${esc(x.surah)} ${ar(x.a1)}–${ar(x.a2)}: ${esc(x.grade)} (${ar(x.pct)}٪)</h4>
    <p class="meta">${date(x.t)} — ${esc((RW[x.riwaya] || '').split(' عن ')[0])} — ${ar(x.errs)} خطأ — ${ar(x.words)} كلمة${x.assignment_id ? ' — ورد' : ''}${x.note ? ' — ملاحظة المحفّظ: ' + esc(x.note) : ''}</p><div class="acts"><button data-go="session/${x.id}">المواضع${staff ? ' والملاحظة' : ''}</button></div></li>`).join('') || '<li>لم يسمّع بعد.</li>'}</ul>`;
  V.student = async function (id) {
    const j = await call('teach.student', { id: +id }); const s = j.student; const st = s.stats; const staff = ['admin', 'teacher'].includes(ME.user.role);
    const mp = await call('teach.map', { id: +id }); const PL = staff ? (await call('teach.plans', { student_id: +id })).plans : [];
    const back = ME.user.role === 'parent' ? 'kids' : 'students';
    $m.innerHTML = `<h2>${esc(s.name)}</h2>${errBox}
      <div class="stats" role="list">${[[st.week_sessions, 'تسميع هذا الأسبوع'], [`${ar(st.week_avg)}٪`, 'متوسط الأسبوع'], [st.week_words, 'كلمة هذا الأسبوع'], [st.sessions, 'كل التسميعات'], [`${ar(st.avg)}٪`, 'المتوسط العام']].map(([v, l]) => `<div class="stat" role="listitem"><b>${ar(v)}</b><span>${l}</span></div>`).join('')}</div>
      <div class="row"><button class="primary" data-go="monthly/${s.id}">التقرير الشهري</button></div>
      ${mapHtml(mp.map)}${badgesHtml(mp.badges, true)}
      ${staff ? `<section class="card"><h3>خطط الحفظ</h3>${PL.length ? `<ul class="list">${PL.map((p) => `<li><h4>${esc(ar(p.name || p.range))}</h4><p class="meta">${ar(p.per_day)} آيات يوميًا — أنجز ${ar(p.pct)}٪${p.next && p.active === 1 ? ' — التالي: ' + esc(ar(p.next)) : ''}</p>${bar(p.pct)}</li>`).join('')}</ul>` : '<p class="muted">لا خطة لهذا الطالب.</p>'}<div class="row"><button data-go="plans">خطط الحفظ</button></div></section>` : ''}
      ${staff ? `<section class="card"><h3>التقرير لولي الأمر</h3><pre style="white-space:pre-wrap;font:inherit">${esc(j.report)}</pre><div class="row">
        ${j.parents.map((p) => `<a class="btn" target="_blank" rel="noopener" href="${waLink(p.phone, j.report)}">أرسله لـ ${esc(p.name)} بواتساب</a>`).join(' ') || '<span class="muted">لا ولي أمر مربوط. أضفه من «أولياء الأمور».</span>'} <button data-copy="${esc(j.report)}">نسخ التقرير</button></div></section>
        <form class="card form" data-f="cert" data-id="${s.id}"><h3>إصدار شهادة</h3>${field('title', 'عنوان الشهادة', { ph: 'إتمام حفظ جزء عمّ برواية حفص' })}${field('detail', 'تفاصيل (اختياري)')}<div class="row"><button type="submit">أصدر الشهادة</button></div></form>
        <div class="row"><button data-go="assign">إرسال ورد</button> <button data-a="reset" data-id="${s.id}" data-name="${esc(s.name)}">كلمة مرور جديدة</button></div><div id="made"></div>` : ''}
      <h3>جلسات التسميع (${ar(j.sessions.length)})</h3>${sessList(j.sessions.slice(0, 15), staff)}${j.sessions.length > 15 ? `<details><summary>الجلسات الأقدم (${ar(j.sessions.length - 15)})</summary>${sessList(j.sessions.slice(15), staff)}</details>` : ''}
      ${j.certificates.length ? `<h3>الشهادات</h3><ul class="list">${j.certificates.map((c) => `<li>${esc(c.title)} — ${date(c.created)} — <a href="#verify/${esc(c.code)}">رمز ${esc(c.code)}</a></li>`).join('')}</ul>` : ''}
      ${j.attendance.length ? `<h3>الحضور</h3><ul class="list">${j.attendance.slice(0, 20).map((a) => `<li>${esc(a.day)}: ${esc(a.status)}</li>`).join('')}</ul>` : ''}
      <div class="row"><button data-go="${back}">رجوع</button></div>`;
  };
  V.session = async function (id) {
    const x = (await call('teach.session', { id: +id })).session; const staff = ['admin', 'teacher'].includes(ME.user.role);
    $m.innerHTML = `<h2>تسميع ${esc(x.surah)} ${ar(x.a1)}–${ar(x.a2)}</h2>${errBox}<p>${esc(x.grade)} (${ar(x.pct)}٪) — ${date(x.t)} — ${esc(RW[x.riwaya] || '')} — ${ar(x.words)} كلمة في ${ar(Math.round(x.dur / 60))} دقيقة</p>
      <h3>المواضع</h3><ul class="log">${(x.log || []).map((l) => `<li class="${esc(l.cls || '')}"><span class="k">${esc(l.k)}:</span> ${String(l.h || '').replace(/<(?!\/?span( class="w")?>)[^>]*>/g, '')}</li>`).join('') || '<li class="info">بلا أخطاء.</li>'}</ul>
      ${staff ? `<form class="card form" data-f="note" data-id="${x.id}">${field('note', 'ملاحظتك للطالب', { type: 'textarea', value: x.note || '' })}<div class="row"><button class="primary" type="submit">حفظ وإرسال</button></div></form>` : x.note ? `<p class="card">ملاحظة المحفّظ: ${esc(x.note)}</p>` : ''}
      <div class="row"><button data-go="student/${x.student_id}">رجوع</button></div>`;
  };

  // ------------------------------------------------------------------ ولي الأمر والطالب
  V.kids = async function () {
    const K = (await call('parent.children')).children;
    $m.innerHTML = `<h2>أبنائي</h2><ul class="list">${K.map((k) => `<li><h4>${esc(k.name)}</h4><p class="meta">${esc(k.halaqa || '')} — هذا الأسبوع ${ar(k.stats.week_sessions)} تسميع${k.stats.week_sessions ? `، متوسط ${ar(k.stats.week_avg)}٪` : ''} — آخر تسميع: ${k.stats.last ? date(k.stats.last) : 'لا يوجد'}</p>
      <div class="acts"><button data-go="student/${k.id}">التفاصيل</button><button data-go="monthly/${k.id}">التقرير الشهري</button></div></li>`).join('') || '<li>لم يُربط بك أي طالب بعد. اطلب ذلك من المؤسسة.</li>'}</ul>`;
  };
  V['s-home'] = async function () {
    const j = await call('stu.sync', { sessions: [] });
    const b = ME.user.halaqa_id ? (await call('teach.board', { halaqa_id: ME.user.halaqa_id })).board : [];
    const mp = await call('teach.map', { id: ME.user.id }); const ch = ME.user.inst_id ? await call('inst.challenge') : { halaqat: [] };
    $m.innerHTML = `<h2>حلقتي وأورادي</h2><p class="muted">التسميع نفسه يكون من تطبيق تالين على الهاتف.</p>
      <h3>أورادي</h3><ul class="list">${j.assignments.map((a) => `<li>${esc(a.kind)}: ${esc(a.surah)} ${ar(a.a1)}–${ar(a.a2)} ${a.done != null ? `<span class="badge">أنجزته ${ar(a.done)}٪</span>` : '<span class="badge warn">لم يُنجز</span>'}</li>`).join('') || '<li>لا أوراد.</li>'}</ul>
      ${b.length ? `<h3>ترتيب الحلقة هذا الأسبوع</h3><ol class="list">${b.map((x) => `<li>${esc(x.name)} — ${ar(x.pts)} نقطة</li>`).join('')}</ol>` : ''}
      ${badgesHtml(mp.badges, true)}${mapHtml(mp.map)}${challengeHtml(ch, ME.user.halaqa_id)}
      <div class="row"><button data-go="monthly/${ME.user.id}">تقريري الشهري</button></div>`;
  };
  V.notices = async function () {
    const N = (await call('notices')).notices;
    $m.innerHTML = `<h2>الإشعارات</h2><ul class="list">${N.map((n) => `<li>${n.seen ? '' : '<span class="badge">جديد</span> '}${esc(n.text)}<p class="meta">${date(n.created)}</p></li>`).join('') || '<li>لا إشعارات.</li>'}</ul>`;
  };
  V.account = async function () {
    $m.innerHTML = `<h2>حسابي</h2>${errBox}<p>${esc(ME.user.name)} — ${esc(ME.user.role_name)}${ME.inst ? ' — ' + esc(ME.inst.name) : ''}</p><p>اسم الدخول: <span dir="ltr">${esc(ME.user.phone)}</span></p>
      <form class="card form" data-f="password"><h3>تغيير كلمة المرور</h3>${field('old', 'الحالية', { type: 'password', ltr: true, ac: 'current-password' })}${field('new', 'الجديدة', { type: 'password', ltr: true, ac: 'new-password' })}<div class="row"><button type="submit">غيّر</button></div></form>
      <div class="row"><button class="danger" data-a="logout">تسجيل الخروج</button></div>`;
  };

  // ------------------------------------------------------------------ 2.2.0: عناصر مشتركة
  const DAYS = [['6', 'السبت'], ['0', 'الأحد'], ['1', 'الاثنين'], ['2', 'الثلاثاء'], ['3', 'الأربعاء'], ['4', 'الخميس'], ['5', 'الجمعة']];
  const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const monthName = (m) => { const [y, mm] = String(m).split('-'); return `${MONTHS[+mm - 1]} ${ar(y)}`; };
  const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
  const pctTxt = (n) => `${ar(n)}٪`;
  // شريط تقدم مع نصه (لا يعتمد على اللون وحده)
  const bar = (pct, label) => `<span class="pbar" role="img" aria-label="${esc(label || pctTxt(pct))}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></span>`;
  function mapHtml(m) {
    const lvl = (x) => (x.m >= x.total ? 'full' : x.m ? 'part' : x.r ? 'rev' : 'none');
    const lvlTxt = { full: 'محفوظ كاملًا', part: 'محفوظ جزئيًا', rev: 'يراجعه', none: 'لم يبدأ' };
    return `<section class="card" aria-labelledby="map-h"><h3 id="map-h">خريطة المصحف</h3>
      <p><strong>${ar(m.pct)}٪</strong> من المصحف محفوظ (${ar(m.memorized)} آية من ${ar(m.total)})${m.reviewing ? `، و${ar(m.reviewing)} آية يراجعها` : ''}.</p>${bar(m.pct, `${ar(m.pct)}٪ من المصحف محفوظ`)}
      <p class="muted">المحفوظ: ما سمّعه برواية حفص بنسبة ٩٠٪ فأكثر. ويراجعه: ما سمّعه بنسبة أقل.</p>
      <ul class="juz" aria-label="الأجزاء">${m.juz.map((j) => { const p = Math.round(100 * j.m / j.total); const L = lvl(j); return `<li class="${L}"><b>الجزء ${ar(j.n)}</b><span>${p ? pctTxt(p) : lvlTxt[L]}</span></li>`; }).join('')}</ul>
      ${m.surahs.length ? `<details><summary>السور التي سمّعها (${ar(m.surahs.length)})</summary><table class="tbl"><caption class="sr-only">حفظ السور</caption><thead><tr><th scope="col">السورة</th><th scope="col">محفوظ</th><th scope="col">يراجعه</th><th scope="col">الحالة</th></tr></thead>
        <tbody>${m.surahs.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td>${ar(x.m)} من ${ar(x.total)}</td><td>${ar(x.r)}</td><td>${lvlTxt[lvl(x)]}</td></tr>`).join('')}</tbody></table></details>` : ''}</section>`;
  }
  function badgesHtml(B, all) {
    const L = all ? B : B.filter((b) => b.got);
    if (!L.length) return '';
    return `<section class="card" aria-labelledby="bd-h"><h3 id="bd-h">الأوسمة (${ar(B.filter((b) => b.got).length)} من ${ar(B.length)})</h3><ul class="badges">${L.map((b) => `<li class="${b.got ? 'got' : ''}"><b>${esc(b.title)}</b><span>${esc(b.desc)}</span>${b.got ? '<span class="sr-only">، حصل عليه</span>' : `<span class="muted">${ar(b.have)} من ${ar(b.need)}</span>`}</li>`).join('')}</ul></section>`;
  }
  function challengeHtml(c, mine) {
    if (!c.halaqat.length) return '';
    return `<section class="card" aria-labelledby="ch-h"><h3 id="ch-h">تحدي الحلقات هذا الأسبوع</h3><p class="muted">الترتيب بمتوسط نقاط الطالب في كل حلقة (الكلمات المسمّعة × نسبة الإتقان)، فتتنافس الحلقة الصغيرة والكبيرة بعدل. يبدأ الأسبوع يوم السبت.</p>
      <ol class="list">${c.halaqat.map((h) => `<li${h.id === mine ? ' aria-current="true" style="border-color:var(--accent)"' : ''}><h4><span class="rank">${ar(h.rank)}</span> ${esc(h.name)}${h.id === mine ? ' <span class="badge">حلقتك</span>' : ''}</h4><p class="meta">${ar(h.avg)} نقطة للطالب — ${ar(h.n)} تسميع — ${ar(h.students)} طالب${h.teacher ? ' — ' + esc(h.teacher) : ''}</p></li>`).join('')}</ol></section>`;
  }
  const surahSel = (id, label, val) => field(id, label, { type: 'select', options: surahOpts(), value: val });

  // ------------------------------------------------------------------ 2.2.0: خطط الحفظ
  V.plans = async function () {
    const H = await halaqatList(); const S = (await call('inst.users', { role: 'student' })).users.filter((s) => s.active); const P = (await call('teach.plans')).plans;
    $m.innerHTML = `<h2>خطط الحفظ</h2><p class="muted">تضع للطالب خطة (مثلًا جزء عمّ، ٥ آيات يوميًا)، فيصله ورد كل يوم من أيام الخطة وحده. ولا يأتيه ورد جديد حتى ينجز السابق، فلا تتراكم عليه الأوراد.</p>${errBox}
      <form class="card form" data-f="plan-new"><h3>خطة جديدة</h3>
        ${field('target', 'إلى', { type: 'select', options: [...H.map((h) => [`h${h.id}`, `كل طلاب حلقة: ${h.name}`]), ...S.map((s) => [`s${s.id}`, `طالب: ${s.name}`])] })}
        ${field('name', 'اسم الخطة (اختياري)', { ph: 'جزء عمّ' })}
        ${surahSel('s1', 'تبدأ من سورة', 78)}${field('a1', 'من الآية', { type: 'number', value: 1, min: 1 })}
        ${surahSel('s2', 'وتنتهي بسورة', 114)}${field('a2', 'إلى الآية (فارغ = آخر السورة)', { type: 'number', min: 1 })}
        ${field('per_day', 'عدد الآيات في اليوم', { type: 'number', value: 5, min: 1 })}
        <fieldset class="row days"><legend>أيام الخطة</legend>${DAYS.map(([v, l]) => `<label><input type="checkbox" name="d${v}"${v === '5' ? '' : ' checked'}> ${l}</label>`).join(' ')}</fieldset>
        ${field('kind', 'النوع', { type: 'select', options: [['حفظ', 'حفظ جديد'], ['مراجعة', 'مراجعة'], ['تثبيت', 'تثبيت']] })}${field('pass_pct', 'نسبة الإتقان المطلوبة', { type: 'number', value: 90, min: 50 })}
        <p id="plan-est" class="muted" aria-live="polite"></p>
        <div class="row"><button class="primary" type="submit">ابدأ الخطة</button></div></form>
      <h3>الخطط (${ar(P.length)})</h3><ul class="list">${P.map((p) => `<li><h4>${esc(p.student)}: ${esc(ar(p.name || p.range))} <span class="badge ${p.active === 1 ? '' : p.active === 2 ? '' : 'warn'}">${p.active === 1 ? 'جارية' : p.active === 2 ? 'تمّت' : 'موقوفة'}</span></h4>
        <p class="meta">${esc(ar(p.range))} — ${ar(p.per_day)} آيات في اليوم — ${esc(p.kind)} — أنجز ${ar(p.done_ayat)} من ${ar(p.total_ayat)} آية${p.active === 1 && p.next ? ` — الورد التالي: ${esc(ar(p.next))} — يبقى نحو ${ar(p.weeks_left)} أسبوع` : ''}${p.pending ? ' — ورد اليوم لم يُنجز بعد' : ''}</p>${bar(p.pct, `أنجز ${ar(p.pct)}٪ من الخطة`)}
        <div class="acts">${p.active !== 2 ? `<button data-a="plan-toggle" data-id="${p.id}" data-v="${p.active === 1 ? 0 : 1}">${p.active === 1 ? 'إيقاف مؤقت' : 'استئناف'}</button>` : ''}<button data-go="student/${p.student_id}">صفحة الطالب</button><button class="danger" data-a="plan-del" data-id="${p.id}">حذف</button></div></li>`).join('') || '<li>لا خطط بعد.</li>'}</ul>`;
    const est = () => {
      const f = $m.querySelector('form[data-f="plan-new"]'); const d = formData(f);
      const c = (s) => (SURAHS[s - 1] || {}).ayahs || 0; let tot = 0;
      const s1 = +d.s1, s2 = +d.s2, a1 = +d.a1 || 1, a2 = +d.a2 || c(s2);
      if (s2 < s1) { byId('plan-est').textContent = 'نهاية الخطة قبل بدايتها'; return; }
      for (let s = s1; s <= s2; s++) tot += c(s); tot -= a1 - 1; tot -= c(s2) - a2;
      const days = DAYS.filter(([v]) => d[`d${v}`]).length; const per = Math.max(1, +d.per_day || 1);
      byId('plan-est').textContent = days && tot > 0 ? `${ar(tot)} آية، تنتهي في نحو ${ar(Math.ceil(tot / per / days))} أسبوع إن أنجز ورده كل يوم.` : '';
    };
    $m.querySelector('form[data-f="plan-new"]').addEventListener('change', est); est();
  };

  // ------------------------------------------------------------------ 2.2.0: المتابعة وتذكير ولي الأمر
  V.follow = async function (idle) {
    const j = await call('teach.followup', { idle: +idle || 3 });
    const msg = (s, p) => `السلام عليكم ${p.name}،\nنحب نطمئنكم على ${s.name} في ${j.inst}:\n${s.why.map((w) => '- ' + ar(w[1])).join('\n')}\nنرجو تشجيعه على التسميع من تطبيق تالين اليوم. جزاكم الله خيرًا.`;
    $m.innerHTML = `<h2>المتابعة</h2><p class="muted">الطلاب الذين تأخروا عن التسميع، أو فات موعد وردهم أو يحين خلال يوم. اضغط زر ولي الأمر فيُفتح واتساب والرسالة مكتوبة.</p>
      <form class="card form" data-f="follow">${field('idle', 'أظهر من لم يسمّع منذ (أيام)', { type: 'number', value: j.idle, min: 1 })}<div class="row"><button type="submit">اعرض</button></div></form>
      <h3>يحتاجون متابعة (${ar(j.students.length)})</h3><ul class="list">${j.students.map((s) => `<li><h4><a href="#student/${s.id}">${esc(s.name)}</a>${s.halaqa ? ` <span class="muted">— ${esc(s.halaqa)}</span>` : ''}</h4>
        <ul>${s.why.map((w) => `<li>${w[0] === 'late' ? '<span class="badge bad">فات الموعد</span> ' : w[0] === 'soon' ? '<span class="badge warn">قريب</span> ' : ''}${esc(ar(w[1]))}</li>`).join('')}</ul>
        <div class="acts">${s.parents.map((p) => `<a class="btn" target="_blank" rel="noopener" href="${waLink(p.phone, msg(s, p))}">ذكّر ${esc(p.name)} بواتساب</a><button data-copy="${esc(msg(s, p))}">نسخ الرسالة</button>`).join('') || '<span class="muted">لا ولي أمر مربوط.</span>'}</div></li>`).join('') || '<li>لا أحد متأخر، ما شاء الله.</li>'}</ul>`;
  };

  // ------------------------------------------------------------------ 2.2.0: الأخطاء المتكررة
  V.mistakes = async function (hid, days) {
    const H = await halaqatList(); days = +days || 30;
    const j = await call('teach.mistakes', { halaqa_id: +hid || 0, days });
    $m.innerHTML = `<h2>الأخطاء المتكررة</h2><p class="muted">أكثر المواضع التي أخطأ فيها الطلاب، مرتبة بعدد الطلاب. ركّز عليها في الدرس.</p>
      <form class="card form" data-f="mistakes">${field('h', 'الحلقة', { type: 'select', options: [['0', ME.user.role === 'admin' ? 'كل الحلقات' : 'كل حلقاتي'], ...H.map((h) => [h.id, h.name])], value: hid || '0' })}
        ${field('d', 'المدة', { type: 'select', options: [['7', 'آخر أسبوع'], ['30', 'آخر شهر'], ['90', 'آخر ٣ أشهر']], value: days })}<div class="row"><button type="submit">اعرض</button></div></form>
      ${j.items.length ? `<table class="tbl"><caption>المواضع في ${ar(j.days)} يومًا (${ar(j.students)} طالب)</caption><thead><tr><th scope="col">الموضع</th><th scope="col">نوع الخطأ</th><th scope="col">الكلمة</th><th scope="col">الطلاب</th><th scope="col">المرات</th></tr></thead>
        <tbody>${j.items.map((x) => `<tr><th scope="row">${esc(x.surah)} الآية ${ar(x.a)}</th><td>${esc(x.k)}</td><td class="w">${esc(x.words.join('، '))}</td><td>${ar(x.students)}</td><td>${ar(x.n)}</td></tr>`).join('')}</tbody></table>` : '<p class="card">لا أخطاء مسجّلة في هذه المدة.</p>'}`;
  };

  // ------------------------------------------------------------------ 2.2.0: التقرير الشهري للطالب (للطباعة أو الحفظ PDF)
  V.monthly = async function (id, month) {
    const r = await call('teach.monthly', { id: +id || ME.user.id, month: month || thisMonth() });
    const maxN = Math.max(1, ...r.weeks.map((w) => w.n));
    const W = 320, Hh = 120, bw = W / r.weeks.length;
    const chart = `<svg viewBox="0 0 ${W} ${Hh + 24}" width="100%" style="max-width:520px" role="img" aria-label="عدد التسميعات في أسابيع الشهر: ${r.weeks.map((w) => `الأسبوع ${ar(w.week)} ${ar(w.n)}`).join('، ')}">
      ${r.weeks.map((w, i) => { const h = Math.round((Hh - 16) * w.n / maxN); const x = (r.weeks.length - 1 - i) * bw; /* من اليمين لليسار */ return `<rect x="${x + bw * 0.2}" y="${Hh - h}" width="${bw * 0.6}" height="${h}" rx="4" fill="var(--accent)"/><text x="${x + bw / 2}" y="${Hh - h - 4}" text-anchor="middle" font-size="11" fill="currentColor">${ar(w.n)}</text><text x="${x + bw / 2}" y="${Hh + 16}" text-anchor="middle" font-size="11" fill="currentColor">الأسبوع ${ar(w.week)}</text>`; }).join('')}</svg>`;
    const att = Object.entries(r.attendance);
    const back = ME.user.role === 'student' ? 's-home' : `student/${r.student.id}`;
    $m.innerHTML = `<div class="no-print row"><label for="mm">الشهر</label><input id="mm" type="month" value="${esc(r.month)}" data-mon="${r.student.id}"> <button class="primary" data-a="print">طباعة / حفظ PDF</button> <button data-go="${back}">رجوع</button></div>
      <article class="report"><header class="rep-head"><h2>التقرير الشهري — ${esc(r.student.name)}</h2><p>${esc(monthName(r.month))} — ${esc(r.inst)}${r.halaqa ? ` — ${esc(r.halaqa.name)}${r.halaqa.teacher ? '، المحفّظ: ' + esc(r.halaqa.teacher) : ''}` : ''}</p></header>
      <div class="stats" role="list">${[[r.sessions, 'تسميع'], [r.days, 'يوم سمّع فيه'], [pctTxt(r.avg), 'متوسط الإتقان'], [r.words, 'كلمة'], [r.minutes, 'دقيقة'], [`${ar(r.assigned_done)}/${ar(r.assigned)}`, 'ورد أُنجز']].map(([v, l]) => `<div class="stat" role="listitem"><b>${typeof v === 'number' ? ar(v) : v}</b><span>${l}</span></div>`).join('')}</div>
      <section class="card"><h3>التسميع في أسابيع الشهر</h3>${chart}
        <table class="tbl"><caption class="sr-only">التسميع بالأسبوع</caption><thead><tr><th scope="col">الأسبوع</th><th scope="col">تسميع</th><th scope="col">متوسط الإتقان</th><th scope="col">كلمات</th></tr></thead><tbody>${r.weeks.map((w) => `<tr><th scope="row">${ar(w.week)}</th><td>${ar(w.n)}</td><td>${w.n ? pctTxt(w.avg) : '—'}</td><td>${ar(w.words)}</td></tr>`).join('')}</tbody></table></section>
      ${r.surahs.length ? `<section class="card"><h3>ما سمّعه هذا الشهر</h3><table class="tbl"><thead><tr><th scope="col">السورة</th><th scope="col">الآيات</th><th scope="col">مرات</th><th scope="col">أفضل نسبة</th></tr></thead><tbody>${r.surahs.map((x) => `<tr><th scope="row">${esc(x.surah)}</th><td>${ar(x.a1)}–${ar(x.a2)}</td><td>${ar(x.n)}</td><td>${pctTxt(x.best)}</td></tr>`).join('')}</tbody></table></section>` : ''}
      ${r.mistakes.length ? `<section class="card"><h3>مواضع تحتاج مراجعة</h3><ul>${r.mistakes.map((x) => `<li>${esc(x.surah)} الآية ${ar(x.a)}: ${esc(x.k)}${x.words.length ? ` (${esc(x.words.join('، '))})` : ''} — ${ar(x.n)} مرة</li>`).join('')}</ul></section>` : ''}
      <section class="card"><h3>الحفظ والحضور</h3><p>المحفوظ من المصحف: <strong>${ar(r.map.pct)}٪</strong> (${ar(r.map.memorized)} آية).</p>${bar(r.map.pct, `${ar(r.map.pct)}٪ من المصحف`)}
        <p>الحضور: ${att.length ? att.map(([k, v]) => `${esc(k)} ${ar(v)}`).join('، ') : 'لم يُسجّل حضور هذا الشهر'}.</p>
        ${r.badges.length ? `<p>الأوسمة: ${r.badges.map((b) => esc(b.title)).join('، ')}</p>` : ''}${r.certificates.length ? `<p>الشهادات: ${r.certificates.map((c) => esc(c.title)).join('، ')}</p>` : ''}</section>
      ${r.notes.length ? `<section class="card"><h3>ملاحظات المحفّظ</h3><ul>${r.notes.map((n) => `<li>${date(n.t)}: ${esc(n.note)}</li>`).join('')}</ul></section>` : ''}
      <p class="muted">صدر من منصة ${esc(byId('site').textContent)} يوم ${date(Date.now() / 1000)}.</p></article>`;
  };
  // التقرير الشهري للمؤسسة
  V.imonthly = async function (month) {
    const r = await call('inst.monthly', { month: month || thisMonth() });
    const t = r.halaqat.reduce((a, h) => ({ students: a.students + h.students, active: a.active + h.active, sessions: a.sessions + h.sessions, words: a.words + h.words }), { students: 0, active: 0, sessions: 0, words: 0 });
    $m.innerHTML = `<div class="no-print row"><label for="mm">الشهر</label><input id="mm" type="month" value="${esc(r.month)}" data-imon="1"> <button class="primary" data-a="print">طباعة / حفظ PDF</button></div>
      <article class="report"><header class="rep-head"><h2>التقرير الشهري — ${esc(r.inst)}</h2><p>${esc(monthName(r.month))}</p></header>
      <div class="stats" role="list">${[[r.halaqat.length, 'حلقة'], [t.students, 'طالب'], [t.active, 'طالب سمّع'], [t.sessions, 'تسميع'], [t.words, 'كلمة']].map(([v, l]) => `<div class="stat" role="listitem"><b>${ar(v)}</b><span>${l}</span></div>`).join('')}</div>
      <table class="tbl"><caption>الحلقات</caption><thead><tr><th scope="col">الحلقة</th><th scope="col">المحفّظ</th><th scope="col">طلاب سمّعوا</th><th scope="col">تسميع</th><th scope="col">متوسط الإتقان</th><th scope="col">إنجاز الأوراد</th><th scope="col">الحضور</th></tr></thead>
      <tbody>${r.halaqat.map((h) => `<tr><th scope="row">${esc(h.name)}</th><td>${esc(h.teacher || '—')}</td><td>${ar(h.active)} من ${ar(h.students)}</td><td>${ar(h.sessions)}</td><td>${h.sessions ? pctTxt(h.avg) : '—'}</td><td>${h.assign_pct == null ? '—' : pctTxt(h.assign_pct)}</td><td>${h.attend_pct == null ? '—' : pctTxt(h.attend_pct)}</td></tr>`).join('') || '<tr><td colspan="7">لا حلقات.</td></tr>'}</tbody></table>
      <p class="muted">صدر من منصة ${esc(byId('site').textContent)} يوم ${date(Date.now() / 1000)}.</p></article>`;
  };

  // ------------------------------------------------------------------ 2.2.0: استيراد الطلاب من Excel
  let IMP = null;
  V.import = async function () {
    const H = await halaqatList();
    const tpl = '﻿اسم الطالب,هاتف الطالب,اسم ولي الأمر,هاتف ولي الأمر\nأحمد محمد,,محمد علي,01000000000\n';
    $m.innerHTML = `<h2>استيراد الطلاب من Excel</h2>${errBox}
      <section class="card"><p>جهّز ملف Excel أو CSV فيه عمود لاسم الطالب، ويمكن معه: هاتف الطالب، واسم ولي الأمر، وهاتف ولي الأمر. السطر الأول عناوين الأعمدة.</p>
        <p class="muted">من غير هاتف للطالب يُنشأ له اسم دخول. وإن كُتب هاتف ولي الأمر يُنشأ حسابه ويُربط بابنه، وإن كان مسجّلًا يُربط فقط.</p>
        <a class="btn" download="taleen-students.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(tpl)}">تنزيل نموذج جاهز</a></section>
      <form class="card form" data-f="imp-file"><h3>١. اختر الملف</h3><div class="row"><label for="impf">ملف الطلاب (xlsx أو csv)</label><input id="impf" type="file" accept=".xlsx,.csv,text/csv"></div><div class="row"><button class="primary" type="submit">اقرأ الملف</button></div></form>
      <div id="imp-prev"></div>`;
    IMP = { H };
  };
  function impPreview(j) {
    const ok = j.rows.filter((r) => !r.problem);
    const H = IMP.H; IMP.rows = ok;
    byId('imp-prev').innerHTML = `<form class="card form" data-f="imp-go"><h3>٢. راجع الأسماء (${ar(j.rows.length)})</h3>
      ${ok.length > j.seats_left ? `<p class="badge bad">عدد الطلاب ${ar(ok.length)} أكبر من المقاعد الفارغة (${ar(j.seats_left)}). رقِّ الباقة أو قلّل الأسماء.</p>` : `<p>المقاعد الفارغة: ${ar(j.seats_left)}.</p>`}
      <table class="tbl"><thead><tr><th scope="col">الطالب</th><th scope="col">هاتفه</th><th scope="col">ولي الأمر</th><th scope="col">هاتف ولي الأمر</th><th scope="col">الحالة</th></tr></thead><tbody>${j.rows.map((r) => `<tr><th scope="row">${esc(r.name)}</th><td dir="ltr">${esc(r.phone)}</td><td>${esc(r.parent)}</td><td dir="ltr">${esc(r.parent_phone)}</td><td>${r.problem ? `<span class="badge bad">لن يُضاف: ${esc(r.problem)}</span>` : 'جاهز'}</td></tr>`).join('')}</tbody></table>
      ${field('ih', 'الحلقة', { type: 'select', options: [...(ME.user.role === 'admin' ? [['', 'بلا حلقة']] : []), ...H.map((h) => [h.id, h.name])] })}
      <div class="row"><button class="primary" type="submit"${ok.length && ok.length <= j.seats_left ? '' : ' disabled'}>أضف ${ar(ok.length)} طالبًا</button></div></form>`;
    byId('imp-prev').querySelector('h3').focus && (byId('imp-prev').querySelector('h3').tabIndex = -1, byId('imp-prev').querySelector('h3').focus());
  }
  function impDone(r) {
    const all = r.made.map((x) => `${x.name}: ${x.login} / ${x.pass}${x.parent ? ` — ولي الأمر ${x.parent.name}: ${x.parent.login}${x.parent.pass ? ' / ' + x.parent.pass : ' (حسابه موجود)'}` : ''}`).join('\n');
    byId('imp-prev').innerHTML = `<section class="card cred"><h3 tabindex="-1">أُضيف ${ar(r.made.length)} طالبًا</h3><p class="muted">كلمات المرور لا تظهر مرة أخرى: اطبعها أو انسخها الآن.</p>
      <div class="row no-print"><button data-copy="${esc(all)}">نسخ الكل</button> <button data-a="print">طباعة البطاقات</button></div>
      ${r.skipped.length ? `<p>ملاحظات: ${r.skipped.map((x) => `${esc(x.name)} (${esc(x.why)})`).join('، ')}</p>` : ''}
      <table class="tbl"><thead><tr><th scope="col">الطالب</th><th scope="col">اسم الدخول</th><th scope="col">كلمة المرور</th><th scope="col">ولي الأمر</th></tr></thead><tbody>${r.made.map((x) => `<tr><th scope="row">${esc(x.name)}</th><td dir="ltr">${esc(x.login)}</td><td dir="ltr">${esc(x.pass)}</td><td>${x.parent ? `${esc(x.parent.name)}: <span dir="ltr">${esc(x.parent.login)}</span>${x.parent.pass ? ` / <span dir="ltr">${esc(x.parent.pass)}</span>` : ''}` : '—'}</td></tr>`).join('')}</tbody></table></section>`;
    byId('imp-prev').querySelector('h3').focus();
  }

  // ------------------------------------------------------------------ 2.3.0: التسميع المباشر (المحفّظ)
  const AGORA_SDK = 'https://download.agora.io/sdk/release/AgoraRTC_N-4.24.8.js';
  const LV = { timer: null, client: null, mic: null, id: 0, words: null, marks: [], kind: 'إبدال', joined: false, peer: null };
  function loadScript(src) { return new Promise((res, rej) => { if (window.AgoraRTC) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('تعذّر تحميل مكتبة المكالمات. تأكد من الإنترنت.')); document.head.appendChild(s); }); }
  async function lvLeave() {
    clearInterval(LV.timer); LV.timer = null;
    try { if (LV.mic) { LV.mic.close(); } if (LV.client) await LV.client.leave(); } catch { /* */ }
    LV.client = null; LV.mic = null; LV.joined = false; LV.id = 0;
  }
  async function lvJoin(id) {
    const j = await call('live.join', { id });
    await loadScript(AGORA_SDK);
    const c = window.AgoraRTC.createClient({ mode: 'rtc', codec: 'vp8' });
    c.on('user-published', async (user, type) => { await c.subscribe(user, type); if (type === 'audio') user.audioTrack.play(); say('الطالب يتحدث الآن'); });
    c.on('user-left', () => say('خرج الطالب من المكالمة', true));
    await c.join(j.app_id, j.channel, j.token, j.uid);
    LV.mic = await window.AgoraRTC.createMicrophoneAudioTrack();
    await c.publish([LV.mic]);
    LV.client = c; LV.joined = true;
  }
  async function lvWords(x) {
    const file = x.riwaya === 'hafs' ? 'hafs' : x.riwaya;
    const d = await fetch(`../../www/data/${file}.json`).then((r) => r.json());
    const A = d[x.s] || []; const out = []; let i = 0;
    for (let a = x.a1; a <= Math.min(x.a2, A.length); a++) {
      const t = Array.isArray(A[a - 1]) ? A[a - 1][0] : A[a - 1];
      out.push({ a, words: t.split(/\s+/).filter(Boolean).map((w) => ({ w, i: i++ })) });
    }
    return out;
  }
  function lvText(x) {
    const marked = {}; LV.marks.forEach((m, k) => { if (m.i >= 0) marked[m.i] = m; });
    return LV.words.map((ay) => `${ay.words.map((w) => { const m = marked[w.i]; return `<button type="button" class="qw${m ? ' marked' : ''}" data-a="lv-word" data-i="${w.i}" data-w="${esc(w.w)}" data-ay="${ay.a}" aria-pressed="${m ? 'true' : 'false'}" aria-label="${esc(w.w)}، الآية ${ar(ay.a)}${m ? '، معلّمة: ' + esc(m.k) : ''}">${esc(w.w)}</button>`; }).join(' ')} <span class="ayn" aria-hidden="true">${ar(ay.a)}</span>`).join(' ');
  }
  function lvMarks() {
    return LV.marks.length ? `<ul class="log">${LV.marks.map((m, k) => `<li class="${['تنبيه', 'تردد', 'زيادة'].includes(m.k) ? 'warn' : ''}"><span class="k">${esc(m.k)}:</span> <span class="w">${esc(m.w)}</span> — الآية ${ar(m.a)} <button type="button" data-a="lv-unmark" data-k="${k}" aria-label="احذف علامة ${esc(m.w)}">حذف</button></li>`).join('')}</ul>` : '<p class="muted">لا علامات بعد. اضغط على الكلمة التي أخطأ فيها.</p>';
  }
  V.live = async function () {
    const q = await call('live.queue');
    const act = q.items.find((x) => x.status === 'active'); const wait = q.items.filter((x) => x.status === 'waiting');
    LV.sig = lvSig(q);
    if (!act && LV.joined) await lvLeave();
    $m.innerHTML = `<h2>التسميع المباشر</h2>${errBox}
      ${q.ready ? '' : '<p class="card" role="alert">التسميع المباشر غير مفعّل بعد: يضيف مالك المنصة مفاتيح Agora من «الإعدادات».</p>'}
      <section class="card row" aria-label="الإتاحة"><button type="button" class="${q.on ? 'danger' : 'primary'}" data-a="lv-toggle" data-v="${q.on ? 0 : 1}" aria-pressed="${q.on ? 'true' : 'false'}"${q.ready ? '' : ' disabled'}>${q.on ? 'إيقاف الإتاحة' : 'أنا متاح للتسميع المباشر الآن'}</button>
        <span>${q.on ? 'طلابك يرون أنك متاح ويطلبون التسميع.' : 'لن يرى طلابك زر التسميع المباشر حتى تتيح نفسك.'} — جلسات اليوم: ${ar(q.today)}</span></section>
      ${act ? `<section class="card live-call" aria-labelledby="lv-h"><h3 id="lv-h">مع ${esc(act.student)} — ${esc(act.surah)} ${ar(act.a1)}–${ar(act.a2)}</h3>
        <p id="lv-state" role="status">${LV.joined ? (act.peer_here ? 'متصل، والطالب في المكالمة' : 'متصل، في انتظار دخول الطالب') : 'جارٍ الاتصال…'}</p>
        <div class="row"><button type="button" data-a="lv-mute" aria-pressed="false">كتم صوتي</button></div>
        <fieldset class="row days"><legend>نوع العلامة عند الضغط على كلمة</legend>${['إبدال', 'نقص', 'زيادة', 'تردد', 'تنبيه', 'تلقين'].map((k) => `<label><input type="radio" name="lvk" value="${k}"${LV.kind === k ? ' checked' : ''}> ${k}</label>`).join(' ')}</fieldset>
        <div id="lv-text" class="qtext" lang="ar">جارٍ تحميل الآيات…</div>
        <h4>العلامات (يراها الطالب فورًا)</h4><div id="lv-marks"></div>
        <form class="form row" data-f="lv-hint"><label for="lvh">رسالة للطالب</label><input id="lvh" name="text" placeholder="أعد الآية من أولها"><button type="submit">أرسل</button></form>
        <form class="card form" data-f="lv-end" data-id="${act.id}"><h4>إنهاء الجلسة</h4>${field('a2', 'وصل إلى الآية', { type: 'number', value: act.a2, min: act.a1 })}${field('pct', 'النسبة (فارغ = تُحسب من العلامات)', { type: 'number', min: 0 })}${field('note', 'ملاحظتك للطالب', { type: 'textarea' })}
          <div class="row"><button class="danger" type="submit">إنهاء وتسجيل التسميع</button></div></form></section>` : ''}
      <h3>في الانتظار (${ar(wait.length)})</h3><ul class="list">${wait.map((x) => `<li><h4>${esc(x.student)}</h4><p class="meta">${esc(x.surah)} ${ar(x.a1)}–${ar(x.a2)} — ينتظر منذ ${ar(Math.max(1, Math.round(x.waited / 60)))} دقيقة${x.peer_here ? '' : ' — قد يكون خرج من التطبيق'}</p>
        <div class="acts"><button class="primary" data-a="lv-accept" data-id="${x.id}"${act ? ' disabled' : ''}>ابدأ معه</button><button data-a="lv-reject" data-id="${x.id}">اعتذر</button></div></li>`).join('') || '<li>لا أحد في الانتظار.</li>'}</ul>`;
    clearInterval(LV.timer);
    LV.timer = setInterval(lvTick, 3000);
    if (act) {
      LV.marks = act.marks;
      if (LV.id !== act.id) { LV.id = act.id; LV.words = await lvWords(act).catch(() => null); }
      lvRender();
      if (!LV.joined) { try { await lvJoin(act.id); const st = byId('lv-state'); if (st) st.textContent = 'متصل، في انتظار دخول الطالب'; say('دخلت المكالمة'); } catch (e) { say(e.message, true); showErr(e.message); } }
    }
  };
  function lvRender() { const t = byId('lv-text'); if (t) t.innerHTML = LV.words ? lvText() : 'تعذّر تحميل نص الآيات.'; const m = byId('lv-marks'); if (m) m.innerHTML = lvMarks(); }
  let lvLastWait = -1;
  const lvSig = (q) => q.items.map((x) => `${x.id}:${x.status}`).join(',') + `|${q.on}`;
  async function lvTick() {
    if (!location.hash.startsWith('#live')) { await lvLeave(); return; }
    try {
      const q = await call('live.queue'); const act = q.items.find((x) => x.status === 'active'); const n = q.items.filter((x) => x.status === 'waiting').length;
      if (lvLastWait >= 0 && n > lvLastWait) say(`طالب جديد في الانتظار، العدد ${n}`, true);
      lvLastWait = n;
      // أي تغيير في الطلبات أو حالتها يعيد رسم الصفحة (المكالمة الجارية لا تنقطع، لأن الاتصال محفوظ)
      if (lvSig(q) !== LV.sig) { const f = document.activeElement && document.activeElement.id; await V.live(); if (f && byId(f)) byId(f).focus(); return; }
      if (act) { const st = byId('lv-state'); if (st) { const t = act.peer_here ? 'متصل، والطالب في المكالمة' : 'متصل، في انتظار دخول الطالب'; if (st.textContent !== t) st.textContent = t; } }
    } catch { /* نحاول في الدورة التالية */ }
  }

  // ------------------------------------------------------------------ الأحداث
  document.addEventListener('click', async (e) => {
    const g = e.target.closest('[data-go]'); if (g) { e.preventDefault(); go(g.dataset.go); return; }
    const c = e.target.closest('[data-copy]'); if (c) { try { await navigator.clipboard.writeText(c.dataset.copy); say('نُسخ'); } catch { say('تعذّر النسخ', true); } return; }
    const b = e.target.closest('[data-a]'); if (!b) return; const d = b.dataset;
    switch (d.a) {
      case 'logout': await call('auth.logout').catch(() => {}); TOKEN = ''; ME = null; localStorage.removeItem('taleen.panel.token'); localStorage.removeItem(XK); location.hash = ''; route(); break;
      case 'inst-days': if (await act(() => call('owner.inst.update', { id: +d.id, add_days: +d.n }), `أُضيف ${d.n} يومًا`)) route(); break;
      case 'inst-active': if (await act(() => call('owner.inst.update', { id: +d.id, active: +d.v }), +d.v ? 'فُعّلت' : 'أُوقفت')) route(); break;
      case 'inst-seats': { const n = prompt(`عدد الطلاب المسموح لـ ${d.name}`); if (n && +n > 0 && await act(() => call('owner.inst.update', { id: +d.id, seats: +n }), 'حُفظ')) route(); break; }
      case 'code-del': if (confirm('حذف هذا الكود؟') && await act(() => call('owner.code.delete', { code: d.code }), 'حُذف')) route(); break;
      case 'halaqa-del': if (confirm(`حذف حلقة ${d.name}؟ يبقى طلابها بلا حلقة.`) && await act(() => call('inst.halaqa.delete', { id: +d.id }), 'حُذفت')) go('halaqat'); break;
      case 'user-active': if (await act(() => call('inst.user.update', { id: +d.id, active: +d.v }), +d.v ? 'فُعّل' : 'أُوقف')) route(); break;
      case 'reset': {
        if (!confirm(`إنشاء كلمة مرور جديدة لـ ${d.name}؟ ستتوقف القديمة.`)) break;
        const r = await act(() => call('inst.user.update', { id: +d.id, reset_pass: 1 }));
        if (r) { const box = byId('made') || $m; box.insertAdjacentHTML('afterbegin', credBox(d.name, r.login, r.pass)); box.querySelector('.cred').scrollIntoView(); say(`كلمة المرور الجديدة ${r.pass.split('').join(' ')}`, true); }
        break;
      }
      case 'link-kid': {
        // قائمة اختيار داخل البطاقة نفسها بدل كتابة الاسم، أسهل مع قارئ الشاشة
        const li = b.closest('li'); const old = li.querySelector('form[data-f="link-kid"]'); if (old) { old.querySelector('select').focus(); break; }
        const kids = (await call('inst.users', { role: 'student' })).users;
        if (!kids.length) { say('لا طلاب بعد', true); break; }
        const fid = `lk-${d.id}`;
        li.insertAdjacentHTML('beforeend', `<form class="form" data-f="link-kid" data-id="${d.id}"><div class="row"><label for="${fid}">اختر الابن</label><select id="${fid}" name="student_id">${kids.map((k) => `<option value="${k.id}">${esc(k.name)}</option>`).join('')}</select></div>
          <div class="acts"><button class="primary" type="submit">ربط</button><button type="button" data-a="link-cancel">إلغاء</button></div></form>`);
        byId(fid).focus(); break;
      }
      case 'link-cancel': { const li = b.closest('li'); b.closest('form').remove(); const x = li.querySelector('[data-a="link-kid"]'); if (x) x.focus(); break; }
      case 'assign-del': if (confirm('حذف الورد؟') && await act(() => call('teach.assign.delete', { id: +d.id }), 'حُذف')) route(); break;
      case 'board': { const r = await act(() => call('teach.board', { halaqa_id: +d.id })); if (r) { byId(`board-${d.id}`).innerHTML = `<ol>${r.board.map((x) => `<li>${esc(x.name)} — ${ar(x.pts)} نقطة (${ar(x.n)} تسميع)</li>`).join('')}</ol>`; say('ظهر الترتيب'); } break; }
      case 'print': window.print(); break;
      case 'lv-toggle': if (await act(() => call('live.toggle', { on: +d.v }), +d.v ? 'أنت متاح الآن للتسميع المباشر' : 'أوقفت الإتاحة')) V.live(); break;
      case 'lv-accept': if (await act(() => call('live.accept', { id: +d.id }), 'بدأت الجلسة')) V.live(); break;
      case 'lv-reject': if (confirm('الاعتذار عن هذا الطلب؟') && await act(() => call('live.cancel', { id: +d.id }), 'اعتذرت عن الطلب')) V.live(); break;
      case 'lv-mute': if (LV.mic) { const m = b.getAttribute('aria-pressed') !== 'true'; await LV.mic.setEnabled(!m); b.setAttribute('aria-pressed', String(m)); b.textContent = m ? 'إلغاء الكتم' : 'كتم صوتي'; say(m ? 'كتمت صوتك' : 'صوتك مسموع'); } break;
      case 'lv-word': {
        if (LV.kind === 'تلقين') {
          const ws = LV.words.flatMap((ay) => ay.words); const k = ws.findIndex((w) => w.i === +d.i); const t = ws.slice(k, k + 4).map((w) => w.w).join(' ');
          if (await act(() => call('live.hint', { id: LV.id, text: t }), 'أُرسل التلقين')) break; break;
        }
        const r = await act(() => call('live.mark', { id: LV.id, k: LV.kind, a: +d.ay, w: d.w, i: +d.i }));
        if (r) { LV.marks = r.marks; lvRender(); say(`علّمت ${LV.kind}: ${d.w}`); const nb = $m.querySelector(`[data-a="lv-word"][data-i="${d.i}"]`); if (nb) nb.focus(); }
        break;
      }
      case 'lv-unmark': { const r = await act(() => call('live.mark', { id: LV.id, remove: +d.k }), 'حُذفت العلامة'); if (r) { LV.marks = r.marks; lvRender(); } break; }
      case 'plan-toggle': if (await act(() => call('teach.plan.update', { id: +d.id, active: +d.v }), +d.v ? 'استؤنفت الخطة' : 'أوقفت الخطة')) route(); break;
      case 'plan-del': if (confirm('حذف الخطة؟ الأوراد التي أُرسلت تبقى.') && await act(() => call('teach.plan.update', { id: +d.id, delete: 1 }), 'حُذفت الخطة')) route(); break;
      case 'pay': { b.disabled = true; const r = await act(() => call('inst.pay.start', { plan_id: +d.id })); if (r) { say('ينتقل الآن إلى صفحة الدفع'); location.href = r.url; } else b.disabled = false; break; }
      default: break;
    }
  });
  document.addEventListener('change', (e) => {
    const t = e.target;
    if (t.name === 'lvk') { LV.kind = t.value; say(`نوع العلامة: ${t.value}`); return; } if (t.id !== 'mm' || !t.value) return;
    location.hash = t.dataset.imon ? `imonthly/${t.value}` : `monthly/${t.dataset.mon}/${t.value}`;
  });
  document.addEventListener('input', (e) => {
    const f = e.target.dataset.filter; if (!f) return; const q = e.target.value.trim();
    byId(f).querySelectorAll(':scope > li').forEach((li) => { li.hidden = q && !li.textContent.includes(q); });
  });
  document.addEventListener('submit', async (e) => {
    const f = e.target.closest('form[data-f]'); if (!f) return; e.preventDefault();
    const d = formData(f); const btn = f.querySelector('[type=submit]'); if (btn) btn.disabled = true;
    try {
      switch (f.dataset.f) {
        case 'login': case 'register': {
          const r = await act(() => call(f.dataset.f === 'login' ? 'auth.login' : 'auth.register', d)); if (!r) break;
          TOKEN = r.token; localStorage.setItem('taleen.panel.token', TOKEN); ME = null; location.hash = ''; await route(); break;
        }
        case 'verify': location.hash = `verify/${d.code.toUpperCase()}`; break;
        case 'codes': {
          const r = await act(() => call('owner.codes.make', { plan_id: +d.plan_id, seats: +d.seats || undefined, months: +d.months || undefined, count: +d.count, note: d.note }));
          if (r) { say(`أُنشئ ${r.codes.length} كود`, true); await show(V['o-codes'], `<section class="cred"><h3>الأكواد الجديدة (${ar(r.codes.length)}) — ${ar(r.seats)} طالب، ${ar(r.months)} شهر</h3><ul>${r.codes.map((c) => `<li dir="ltr" style="text-align:right">${esc(c)}</li>`).join('')}</ul><button data-copy="${esc(r.codes.join('\n'))}">نسخ الكل</button></section>`); }
          break;
        }
        case 'plan': if (await act(() => call('owner.plan.save', { ...d, id: +d.id || 0 }), 'حُفظت الباقة')) route(); break;
        case 'settings': if (await act(() => call('owner.settings', { ...d, save: 1, open_register: d.open_register ? '1' : '0' }), 'حُفظت الإعدادات')) route(); break;
        case 'halaqa': if (await act(() => call('inst.halaqa.save', { ...d, id: +d.id || 0 }), 'حُفظت الحلقة')) go('halaqat'); break;
        case 'add-student': case 'add-staff': {
          const role = f.dataset.role || 'student';
          const r = await act(() => call('inst.user.add', { ...d, role, halaqa_id: d.halaqa_id ? +d.halaqa_id : null, student_id: d.student_id ? +d.student_id : 0 }));
          if (r) { const name = d.name; await route(); byId('made').innerHTML = credBox(name, r.login, r.pass); say(`أُضيف ${name}. اسم الدخول ${r.login}، وكلمة المرور ${r.pass.split('').join(' ')}`, true); }
          break;
        }
        case 'assign': {
          const t = d.target || ''; const body = { ...d, s: +d.s, a1: +d.a1, a2: +d.a2, pass_pct: +d.pass_pct, due: d.due ? Math.floor(new Date(d.due).getTime() / 1000) : 0 };
          if (t[0] === 'h') body.halaqa_id = +t.slice(1); else body.student_id = +t.slice(1);
          const r = await act(() => call('teach.assign', body)); if (r) { say(`أُرسل الورد إلى ${r.students} طالب`, true); route(); }
          break;
        }
        case 'plan-new': {
          const t = d.target || ''; const days = DAYS.filter(([v]) => d[`d${v}`]).map(([v]) => +v);
          const body = { name: d.name, s1: +d.s1, a1: +d.a1 || 1, s2: +d.s2, a2: +d.a2 || 0, per_day: +d.per_day, days, kind: d.kind, pass_pct: +d.pass_pct };
          if (t[0] === 'h') body.halaqa_id = +t.slice(1); else body.student_id = +t.slice(1);
          const r = await act(() => call('teach.plan.save', body)); if (r) { say(`بدأت الخطة لـ ${ar(r.students)} طالب${r.skipped && r.skipped.length ? `، وتُخطّي ${r.skipped.length} عندهم خطة لنفس الآيات` : ''}`, true); route(); }
          break;
        }
        case 'follow': location.hash = `follow/${+d.idle || 3}`; break;
        case 'mistakes': location.hash = `mistakes/${d.h}/${d.d}`; break;
        case 'imp-file': {
          const file = byId('impf').files[0]; if (!file) { say('اختر الملف أولًا', true); break; }
          const fd = new FormData(); fd.append('file', file);
          const r = await act(async () => { const res = await fetch(`${API}?r=inst.import.preview`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: fd }); const j = await res.json(); if (!j.ok) throw new Error(j.error); return j; });
          if (r) { impPreview(r); say(`قرأت ${r.rows.length} اسمًا`); }
          break;
        }
        case 'imp-go': { const r = await act(() => call('inst.import.commit', { halaqa_id: d.ih ? +d.ih : 0, rows: IMP.rows })); if (r) { impDone(r); say(`أُضيف ${r.made.length} طالبًا`, true); } break; }
        case 'lv-hint': if (await act(() => call('live.hint', { id: LV.id, text: d.text }), 'أُرسلت الرسالة')) f.reset(); break;
        case 'lv-end': {
          if (!confirm('إنهاء الجلسة وتسجيل التسميع؟')) break;
          const r = await act(() => call('live.end', { id: +f.dataset.id, a2: +d.a2, pct: d.pct, note: d.note }));
          if (r) { await lvLeave(); say(`سُجّل التسميع: ${r.grade} ${r.pct}٪${r.done ? '، وأُنجز الورد' : ''}`, true); V.live(); }
          break;
        }
        case 'link-kid': if (await act(() => call('inst.parent.link', { parent_id: +f.dataset.id, student_id: +d.student_id }), 'رُبط الابن بولي الأمر')) route(); break;
        case 'att-pick': location.hash = `attend/${d.h}/${d.d}`; break;
        case 'att': {
          const marks = {}; f.querySelectorAll('input[type=radio]:checked').forEach((r) => { marks[r.name.slice(2)] = r.value; });
          if (await act(() => call('teach.attendance', { halaqa_id: +f.dataset.h, day: f.dataset.d, marks }), 'حُفظ الحضور')) route();
          break;
        }
        case 'redeem': if (await act(() => call('inst.code.redeem', d), 'فُعّل الاشتراك. بارك الله لكم.')) { ME = null; route(); } break;
        case 'cert': { const r = await act(() => call('teach.cert', { ...d, student_id: +f.dataset.id })); if (r) { say(`صدرت الشهادة برمز ${r.code}`, true); await route(); byId('made').innerHTML = `<p class="cred">صدرت الشهادة. رابط التحقق: <a href="#verify/${esc(r.code)}" dir="ltr">${esc(r.verify)}</a> <button data-copy="${esc(r.verify)}">نسخ</button></p>`; } break; }
        case 'note': if (await act(() => call('teach.note', { id: +f.dataset.id, note: d.note }), 'حُفظت الملاحظة وأُرسلت للطالب')) break; break;
        case 'password': if (await act(() => call('auth.password', d), 'تغيّرت كلمة المرور')) f.reset(); break;
        default: break;
      }
    } finally { if (btn && document.body.contains(btn)) btn.disabled = false; }
  });
  window.addEventListener('hashchange', route);

  (async function main() {
    try { const m = await fetch('meta.json').then((r) => r.json()); SURAHS = m.surahs; } catch { SURAHS = Array.from({ length: 114 }, (_, i) => ({ n: i + 1, name: `سورة ${i + 1}`, ayahs: 286 })); }
    try { const p = await fetch(`${API}?r=ping`).then((r) => r.json()); if (p.name) { byId('site').textContent = p.name; document.title = `لوحة ${p.name}`; } } catch { /* */ }
    route();
  })();
})();
