/* تالين — لوحة المطوّر. لا تُرسل إلا لحساب المطوّر (api.php?r=dev.ui)، ومجلد lib محجوب عن المتصفح.
   فيها: الرؤية بعين المستخدم، والتحديث برفع ملف zip، وفحص الإصدار والملفات. وتظهر معها أقسام مالك المنصة كلها. */
'use strict';
const { V, MENUS, HOOKS, XK, call, act, say, esc, ar, date, ago, field, go, route, byId, $m, API } = T;

MENUS.dev = [['d-view', 'الرؤية بعين المستخدم'], ['d-update', 'التحديث'], ['d-version', 'فحص الإصدار'], ...MENUS.owner.filter(([v]) => v !== 'account'), ['account', 'حسابي']];

/* ------------------------------------------------------------ شريط «تشاهد بعين ...» يظهر للمطوّر وحده أثناء الرؤية */
HOOKS.nav.push(() => {
  const old = byId('x-bar'); if (old) old.remove();
  const me = T.me(); const dev = localStorage.getItem(XK);
  if (!me || !dev || me.user.role === 'dev') return;
  const bar = document.createElement('div');
  bar.id = 'x-bar'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', 'الرؤية بعين المستخدم');
  bar.style.cssText = 'margin-top:.5rem;background:#fff4dc;color:#5a3b00;border-radius:14px;padding:.35rem .8rem;display:flex;flex-wrap:wrap;gap:.5rem;align-items:center;font-weight:700';
  bar.innerHTML = `<span>تشاهد الآن بعين: ${esc(me.user.name)} — ${esc(me.user.role_name)}${me.inst ? '، ' + esc(me.inst.name) : ''}</span>
    <button type="button" id="x-back" style="min-height:40px;background:#5a3b00;color:#fff;border:0">رجوع إلى حساب المطوّر</button>`;
  document.querySelector('header.top').appendChild(bar);
  byId('x-back').addEventListener('click', backToDev);
});
async function backToDev() {
  const dev = localStorage.getItem(XK); if (!dev) return;
  try { await call('auth.logout'); } catch { /* رمز الرؤية انتهى */ }
  localStorage.removeItem(XK); T.setToken(dev);
  location.hash = 'd-view'; await route(); say('رجعت إلى حساب المطوّر', true);
}

/* ------------------------------------------------------------ الرؤية بعين المستخدم */
V['d-view'] = async function (q) {
  q = q || '';
  const L = (await call('dev.users', { q })).users;
  $m.innerHTML = `<h2>الرؤية بعين المستخدم</h2>
    <p class="muted">اختر أي حساب لتفتح المنصة كما يراها صاحبها تمامًا. لا يتغيّر آخر دخوله ولا تُعلَّم إشعاراته مقروءة، ويظهر لك شريط للرجوع.</p>
    <form class="card form" data-xf="find">${field('xq', 'ابحث بالاسم أو الهاتف أو المؤسسة', { type: 'search', value: q })}<div class="row"><button class="primary" type="submit">بحث</button></div></form>
    <h3>الحسابات (${ar(L.length)}${L.length >= 60 ? '، أول ٦٠' : ''})</h3>
    <ul class="list">${L.map((u) => `<li><h4>${esc(u.name)} <span class="badge">${esc(u.role_name)}</span>${u.active ? '' : ' <span class="badge bad">موقوف</span>'}</h4>
      <p class="meta">${u.inst ? esc(u.inst) + ' — ' : ''}${u.halaqa ? esc(u.halaqa) + ' — ' : ''}الدخول: <span dir="ltr">${esc(u.phone)}</span> — آخر دخول: ${ago(u.last_seen)}</p>
      <div class="acts"><button type="button" class="primary" data-xa="view" data-id="${u.id}" aria-label="ادخل بعين ${esc(u.name)}">ادخل بعينه</button></div></li>`).join('') || '<li>لا نتائج.</li>'}</ul>`;
};

/* ------------------------------------------------------------ التحديث */
V['d-update'] = async function () {
  const v = await call('dev.version');
  $m.innerHTML = `<h2>التحديث</h2>
    <section class="card"><p>الإصدار الحالي: <strong dir="ltr">${esc(v.version)}</strong> — مخطط قاعدة البيانات ${ar(v.schema)}</p>
      <p class="muted">ارفع ملف التحديث (taleen-update-v….zip). يُطبَّق مباشرة من غير ملف تثبيت، وتُحفظ نسخة من الملفات القديمة قبل استبدالها، وتُرقّى قاعدة البيانات وحدها. ملف التثبيت ومجلد data لا يُلمسان.</p></section>
    <form class="card form" data-xf="update"><h3>رفع ملف تحديث</h3>
      <div class="row"><label for="xfile">ملف التحديث (zip)</label><input id="xfile" name="file" type="file" accept=".zip,application/zip"></div>
      <div class="row"><button class="primary" type="submit">ارفع وطبّق التحديث</button></div></form>
    <div id="x-res" role="status"></div>
    ${v.backups.length ? `<h3>النسخ الاحتياطية قبل التحديثات</h3><ul class="list">${v.backups.map((b) => `<li dir="ltr" style="text-align:right">${esc(b)}</li>`).join('')}</ul><p class="muted">محفوظة في server/data/backups على الاستضافة.</p>` : ''}`;
};

/* ------------------------------------------------------------ فحص الإصدار والملفات */
V['d-version'] = async function () {
  const v = await call('dev.version');
  const ok = (b) => (b ? 'سليم' : 'يحتاج مراجعة');
  const filesOk = v.checked && !v.bad && !v.missing;
  $m.innerHTML = `<h2>فحص الإصدار والملفات</h2>
    <section class="card"><h3>الإصدار</h3>
      <p>إصدار الكود: <strong dir="ltr">${esc(v.version)}</strong>${v.files_version && v.files_version !== v.version ? ` — <span class="badge bad">قائمة الملفات لإصدار ${esc(v.files_version)}</span>` : ''}${v.built ? ` — بُني ${esc(v.built)}` : ''}</p>
      <p>تحديث التطبيق التلقائي: ${v.ota_web ? `واجهة رقم ${ar(v.ota_web)} (تحتاج إصدار أندرويد ${ar(v.ota_native)} أو أحدث)${v.ota_signed ? ' <span class="badge">موقّعة</span>' : ' <span class="badge bad">غير موقّعة</span>'}` : '<span class="badge bad">لا يوجد — ارفع حزمة التحديث المبنية على GitHub</span>'}</p>
      <p>مخطط قاعدة البيانات: ${ar(v.schema)} من ${ar(v.schema_code)} <span class="badge ${v.schema >= v.schema_code ? '' : 'bad'}">${v.schema >= v.schema_code ? 'محدّث' : 'يحتاج ترقية'}</span></p></section>
    <section class="card"><h3>البيئة</h3><table style="width:100%;border-collapse:collapse"><caption class="sr-only">فحص بيئة الاستضافة</caption>
      <thead><tr><th scope="col" style="text-align:right">البند</th><th scope="col" style="text-align:right">القيمة</th><th scope="col" style="text-align:right">الحالة</th></tr></thead>
      <tbody>${v.env.map(([k, val, good]) => `<tr style="border-top:1px solid var(--line)"><th scope="row" style="text-align:right;font-weight:600">${esc(k)}</th><td dir="auto">${esc(val)}</td><td><span class="badge ${good ? '' : 'bad'}">${ok(good)}</span></td></tr>`).join('')}</tbody></table></section>
    <section class="card"><h3>الملفات</h3>
      <p>${v.checked ? `فُحص ${ar(v.checked)} ملفًا: ${filesOk ? 'كلها مطابقة للإصدار' : `${ar(v.bad)} مختلف و${ar(v.missing)} ناقص`}` : 'لا توجد قائمة ملفات (manifest.json) للمقارنة.'}</p>
      ${v.files.length ? `<ul class="list">${v.files.map((f) => `<li><span dir="ltr">${esc(f.path)}</span> — <span class="badge bad">${esc(f.state)}</span></li>`).join('')}</ul>` : ''}</section>`;
};

/* ------------------------------------------------------------ الأحداث */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-xa]'); if (!b) return;
  if (b.dataset.xa === 'view') {
    b.disabled = true;
    const r = await act(() => call('dev.view', { id: +b.dataset.id }));
    if (!r) { b.disabled = false; return; }
    localStorage.setItem(XK, T.token()); T.setToken(r.token);
    location.hash = ''; await route();
    say(`تشاهد الآن بعين ${r.user.name}، ${r.user.role_name}. زر الرجوع في أعلى الصفحة.`, true);
  }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-xf]'); if (!f) return; e.preventDefault();
  if (f.dataset.xf === 'find') { location.hash = `d-view/${encodeURIComponent(byId('xq').value.trim())}`; return; }
  if (f.dataset.xf === 'update') {
    const file = byId('xfile').files[0]; const res = byId('x-res');
    if (!file) { say('اختر ملف التحديث أولًا', true); byId('xfile').focus(); return; }
    if (!confirm(`تطبيق التحديث «${file.name}» على المنصة الآن؟`)) return;
    const btn = f.querySelector('[type=submit]'); btn.disabled = true; res.innerHTML = '<p class="card">جارٍ الرفع والتطبيق…</p>'; say('جارٍ رفع التحديث وتطبيقه');
    try {
      const fd = new FormData(); fd.append('file', file);
      const r = await fetch(`${API}?r=dev.update`, { method: 'POST', headers: { Authorization: `Bearer ${T.token()}` }, body: fd });
      let j; try { j = await r.json(); } catch { j = { ok: false, error: 'رد غير مفهوم من الخادم (قد يكون الملف أكبر من المسموح).' }; }
      if (!j.ok) throw new Error(j.error);
      const good = !j.failed.length;
      res.innerHTML = `<section class="card"><h3>${good ? 'تم التحديث بنجاح' : 'تم التحديث مع مشكلات'}</h3>
        <p>الإصدار: <strong dir="ltr">${esc(j.version)}</strong> — كُتب ${ar(j.written)} ملفًا${j.backup ? ` — النسخة الاحتياطية: <span dir="ltr">${esc(j.backup)}</span>` : ''}</p>
        ${j.skipped.length ? `<p class="muted">تُجوهل ${ar(j.skipped.length)} ملفًا (ملف التثبيت أو مجلد data).</p>` : ''}
        ${j.failed.length ? `<p>تعذّرت كتابة:</p><ul>${j.failed.map((x) => `<li dir="ltr" style="text-align:right">${esc(x)}</li>`).join('')}</ul>` : '<p>أعد تحميل الصفحة لترى الإصدار الجديد.</p>'}
        <div class="row"><button type="button" onclick="location.reload()">إعادة تحميل الصفحة</button></div></section>`;
      say(good ? `تم التحديث إلى الإصدار ${j.version}` : 'تم التحديث مع مشكلات، راجع التفاصيل', true);
    } catch (err) { res.innerHTML = `<p class="card" style="background:var(--bad-soft);color:var(--bad)">${esc(err.message)}</p>`; say(err.message, true); }
    btn.disabled = false;
  }
});
