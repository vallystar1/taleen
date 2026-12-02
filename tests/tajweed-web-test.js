// اختبار المصحّح على الهاتف بمحرّك onnxruntime-web الحقيقي (زي اللي جوه التطبيق) + ميكروفون وهمي من ملف تلاوة
// الاستعمال: node tests/tajweed-web-test.js <BASE> <wav> [mock-helper-port]
const { chromium } = require('playwright');
let pass = 0, fail = 0; const ok = (n, c, x) => { if (c) { pass++; console.log('✓ ' + n); } else { fail++; console.log('✗ ' + n + (x ? ' — ' + x : '')); } };
const [BASE, WAV, HP] = process.argv.slice(2);
const EXE = process.env.CHROME || undefined; const logs = [];
const mockOrt = (mutate) => `
  window.ort = { env: { wasm: {} }, Tensor: function (type, data, dims) { this.type = type; this.data = data; this.dims = dims; },
    InferenceSession: { create: async () => ({ run: async (f) => {
      const fr = f.mel.dims[2]; window.__runs = (window.__runs || 0) + 1;
      const r = await fetch('http://127.0.0.1:${HP}/?frames=' + fr + '&riwaya=' + Number(f.riwaya.data[0]) + '&mutate=${mutate}', { method: 'POST', body: f.mel.data.buffer });
      const dims = r.headers.get('X-Dims').split(',').map(Number);
      return { logprobs: { dims, data: new Float32Array(await r.arrayBuffer()) } };
    } }) } };`;
(async () => {
  const b = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${WAV}`, '--autoplay-policy=no-user-gesture-required'] });
  async function session(mutate, settings) {
    const ctx = await b.newContext({ permissions: ['microphone'] });
    const p = await ctx.newPage(); const errs = []; p.on('console', (m) => logs.push(m.type() + ': ' + m.text())); p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(JSON.stringify(m.location()))) errs.push('console: ' + m.text() + ' @ ' + JSON.stringify(m.location())); }); p.on('response', (r) => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); });
    if (HP) await p.addInitScript(mockOrt(mutate)); else if (mutate) return null;
    await p.addInitScript((st) => localStorage.setItem('taleen.v1', JSON.stringify({ solo: true, settings: st })), settings);
    await p.goto(BASE + '/www/index.html'); await p.waitForSelector('#bnav button');
    await p.getByRole('button', { name: 'سمّعني' }).first().click(); await p.waitForSelector('#mic');
    const t0 = Date.now(); await p.click('#mic');
    await p.waitForSelector('.score', { timeout: 40000 }).catch(() => {});
    return { p, ctx, errs, ms: Date.now() - t0 };
  }
  const base = { voice: 'off', typeMode: false, surah: 1, from: 1, to: 2, hintSec: 0, mode: 'tasmee', riwaya: 'hafs', engine: 'local', level: 'mid' };
  // 1) قراءة صحيحة (الحصري: الفاتحة ١-٢)
  let { p, ctx, errs, ms } = await session(0, base);
  let t = await p.locator('main').innerText();
  if (!(await p.locator('.score').count())) {
    console.log('— تشخيص —', JSON.stringify(await p.evaluate(() => ({ pos: (document.getElementById('rpos') || {}).textContent, alert: document.getElementById('alert').textContent, live: document.getElementById('live').textContent,
      ort: !!window.ort, stats: window.TaleenHear.model.stats, sess: !!window.TaleenHear.model.sess, log: (document.getElementById('rlog') || {}).textContent, iso: window.crossOriginIsolated }))));
    console.log('— الكونسول —', logs.slice(-30).join('\n'));
  }
  ok(`قراءة صحيحة: النتيجة ظهرت لوحدها بعد آخر آية (${Math.round(ms / 1000)} ث)`, await p.locator('.score').count() === 1, t.slice(0, 300));
  ok('قراءة صحيحة: ممتاز ١٠٠٪', t.includes('١٠٠٪') && t.includes('ممتاز'), t.slice(0, 200));
  ok('قراءة صحيحة: ٨ كلمات', t.includes('٨ كلمات'), t.slice(0, 300));
  ok('تسجيل التسميع يتسمع في النتيجة', await p.locator('audio[aria-label="تسجيل تسميعك"]').count() === 1);
  const h = await p.evaluate(() => (JSON.parse(localStorage.getItem('taleen.v1')).history || [])[0]);
  ok('السجل: محفوظ بالمصحّح على الهاتف', h && h.engine === 'local' && h.a1 === 1 && h.a2 === 2 && h.pct === 100, JSON.stringify(h).slice(0, 200));
  ok('لا أخطاء (صحيحة)', errs.length === 0, errs.join(' | '));
  const st = await p.evaluate(() => (window.TaleenHear.model.stats || []));
  console.log('سرعة المحرّك:', JSON.stringify(st));
  ok('المحرّك أسرع من القراءة نفسها', st.length > 0 && st.every((x) => x.ms < x.audio * 1000), JSON.stringify(st));
  await ctx.close();
  // 2) غلط حركة: ضمة → كسرة (بالموك بس)
  const s2 = HP ? await session(1, base) : null;
  if (!s2) console.log('… اختبار غلط الحركة بيحتاج الموك، اتخطّى'); else ({ p, ctx, errs, ms } = s2);
  if (s2) {
  t = await p.locator('main').innerText();
  ok('غلط حركة: النتيجة أقل من ١٠٠٪', await p.locator('.score').count() === 1 && !t.includes('١٠٠٪'), t.slice(0, 300));
  ok('غلط حركة: الملاحظة «الحركة: كسرة بدل ضمة»', t.includes('الحركة: كسرة بدل ضمة'), t.slice(0, 600));
  const hv = await p.evaluate(() => JSON.parse(localStorage.getItem('taleen.v1')).history[0]);
  ok('غلط حركة: اتسجّل في السجل', hv && hv.errs === 1 && hv.log.length >= 1, JSON.stringify(hv).slice(0, 300));
  ok('لا أخطاء (حركة)', errs.length === 0, errs.join(' | '));
  await ctx.close();
  }
  // 3) إيقاف في النص
  {
    const ctx3 = await b.newContext({ permissions: ['microphone'] }); const p3 = await ctx3.newPage(); const e3 = [];
    p3.on('pageerror', (e) => e3.push(e.message));
    if (HP) await p3.addInitScript(mockOrt(0)); await p3.addInitScript((st) => localStorage.setItem('taleen.v1', JSON.stringify({ solo: true, settings: st })), { ...base, to: 7 });
    await p3.goto(BASE + '/www/index.html'); await p3.waitForSelector('#bnav button');
    await p3.getByRole('button', { name: 'سمّعني' }).first().click(); await p3.waitForSelector('#mic'); await p3.click('#mic');
    await p3.waitForTimeout(9000);
    const pos = await p3.locator('#rpos').innerText();
    ok('أثناء القراءة: مكان الطالب ظاهر', /الآية/.test(pos), pos);
    const t1 = Date.now(); await p3.click('#mic'); await p3.waitForSelector('.score', { timeout: 20000 }).catch(() => {});
    const tt = await p3.locator('main').innerText();
    ok(`إيقاف في النص: نتيجة للي اتقرا بس (${Date.now() - t1}ms)`, await p3.locator('.score').count() === 1 && /إلى [١٢]/.test(tt), tt.slice(0, 300));
    ok('لا أخطاء (إيقاف)', e3.length === 0, e3.join(' | '));
    await ctx3.close();
  }
  // 4) جوجل لسه شغال لو اختاره
  {
    const ctx4 = await b.newContext({ permissions: ['microphone'] }); const p4 = await ctx4.newPage();
    await p4.addInitScript((st) => localStorage.setItem('taleen.v1', JSON.stringify({ solo: true, settings: st })), { ...base, engine: 'google', typeMode: true });
    await p4.goto(BASE + '/www/index.html'); await p4.waitForSelector('#bnav button');
    await p4.getByRole('button', { name: 'الإعدادات' }).click();
    ok('الإعدادات: اختيار المصحّح ظاهر', await p4.locator('#s-eng').count() === 1 && (await p4.inputValue('#s-eng')) === 'google');
    await ctx4.close();
  }
  await b.close(); console.log(`\nالنتيجة: ${pass} نجح، ${fail} فشل`);
})().catch((e) => { console.error('توقف:', e.message); process.exit(2); });
