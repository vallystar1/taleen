/* تالين — «الأذن»: تسجيل التلاوة من الميكروفون، وتقطيعها عند كل وقفة نَفَس، وتحليلها بنموذج التجويد على الموبايل نفسه.
   الصوت 16000 هرتز أحادي → log-mel بتاع Whisper (80 شريحة) → النموذج (ONNX عبر onnxruntime-web) → حروف بحركاتها ومدودها. */
(function (root) {
  'use strict';
  const SR = 16000, NFFT = 400, HOP = 160, NMEL = 80, NBIN = NFFT / 2 + 1, LEAD = 0.4;

  /* ------------------------------------------------ log-mel (مطابق لـ faster-whisper FeatureExtractor) */
  let FILT = null, WIN = null, COS = null, SIN = null;
  function hzToMel(f) { const fsp = 200 / 3, minHz = 1000, minMel = minHz / fsp, ls = Math.log(6.4) / 27; return f >= minHz ? minMel + Math.log(f / minHz) / ls : f / fsp; }
  function melToHz(m) { const fsp = 200 / 3, minHz = 1000, minMel = minHz / fsp, ls = Math.log(6.4) / 27; return m >= minMel ? minHz * Math.exp(ls * (m - minMel)) : fsp * m; }
  function init() {
    if (FILT) return;
    WIN = new Float64Array(NFFT); for (let n = 0; n < NFFT; n++) WIN[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / NFFT);
    COS = new Float64Array(NBIN * NFFT); SIN = new Float64Array(NBIN * NFFT);
    for (let k = 0; k < NBIN; k++) for (let n = 0; n < NFFT; n++) { const a = (2 * Math.PI * k * n) / NFFT; COS[k * NFFT + n] = Math.cos(a); SIN[k * NFFT + n] = Math.sin(a); }
    const freqs = new Float64Array(NBIN); for (let k = 0; k < NBIN; k++) freqs[k] = (k * SR) / NFFT;
    const lo = hzToMel(0), hi = hzToMel(SR / 2), melf = new Float64Array(NMEL + 2);
    for (let i = 0; i < NMEL + 2; i++) melf[i] = melToHz(lo + ((hi - lo) * i) / (NMEL + 1));
    FILT = new Float32Array(NMEL * NBIN);
    for (let i = 0; i < NMEL; i++) {
      const enorm = 2 / (melf[i + 2] - melf[i]);
      for (let k = 0; k < NBIN; k++) {
        const lower = (freqs[k] - melf[i]) / (melf[i + 1] - melf[i]), upper = (melf[i + 2] - freqs[k]) / (melf[i + 2] - melf[i + 1]);
        FILT[i * NBIN + k] = Math.max(0, Math.min(lower, upper)) * enorm;
      }
    }
  }
  // x: Float32Array صوت 16 كيلو → { data: Float32Array [80 × frames], frames }
  function logMel(x) {
    init();
    const pad = NFFT / 2, L = x.length + 2 * pad, xp = new Float32Array(L);
    for (let i = 0; i < L; i++) { let j = i - pad; if (j < 0) j = -j; else if (j >= x.length) j = 2 * (x.length - 1) - j; xp[i] = x[Math.max(0, Math.min(x.length - 1, j))]; }
    const n = 1 + Math.floor((L - NFFT) / HOP), frames = n - 1; // آخر إطار بيتشال زي Whisper
    const mag = new Float64Array(NBIN), fr = new Float64Array(NFFT);
    const out = new Float32Array(NMEL * frames); let mx = -Infinity;
    for (let t = 0; t < frames; t++) {
      const o = t * HOP; for (let i = 0; i < NFFT; i++) fr[i] = xp[o + i] * WIN[i];
      for (let k = 0; k < NBIN; k++) {
        let re = 0, im = 0; const c = k * NFFT;
        for (let i = 0; i < NFFT; i++) { re += fr[i] * COS[c + i]; im -= fr[i] * SIN[c + i]; }
        mag[k] = re * re + im * im;
      }
      for (let m = 0; m < NMEL; m++) {
        let s = 0; const f = m * NBIN; for (let k = 0; k < NBIN; k++) s += FILT[f + k] * mag[k];
        const v = Math.log10(Math.max(s, 1e-10)); out[m * frames + t] = v; if (v > mx) mx = v;
      }
    }
    for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], mx - 8) + 4) / 4;
    return { data: out, frames };
  }

  /* ------------------------------------------------ النموذج */
  const M = { sess: null, ort: null, phonemes: null, loading: null };
  async function loadModel(base) {
    if (M.sess) return M;
    if (M.loading) return M.loading;
    M.loading = (async () => {
      const ort = root.ort; if (!ort) throw new Error('محرك النموذج غير موجود');
      ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = new URL(base + 'ort/', root.location.href).href;
      const cfg = await (await fetch(base + 'config.json')).json();
      M.phonemes = cfg.phonemes; M.riwayat = cfg.riwayat;
      M.sess = await ort.InferenceSession.create(base + 'model.onnx', { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
      M.ort = ort; return M;
    })();
    try { return await M.loading; } catch (e) { M.loading = null; throw e; }
  }
  // صوت مقطع (≤ 30 ث) → { heard, probs, times } زي inference.hear
  async function hearChunk(x, riwaya) {
    const lead = Math.round(SR * LEAD), y = new Float32Array(x.length + 2 * lead); y.set(x, lead);
    const mel = logMel(y); const fr = Math.min(3000, Math.floor(mel.frames / 2) * 2);
    let data = mel.data;
    if (fr !== mel.frames) { data = new Float32Array(NMEL * fr); for (let m = 0; m < NMEL; m++) data.set(mel.data.subarray(m * mel.frames, m * mel.frames + fr), m * fr); }
    const { ort } = M;
    const t0 = performance.now();
    const res = await M.sess.run({ mel: new ort.Tensor('float32', data, [1, NMEL, fr]), riwaya: new ort.Tensor('int64', BigInt64Array.from([BigInt(Math.max(0, M.riwayat.indexOf(riwaya || 'hafs')))]), [1]) });
    const lp = res.logprobs; const [, frames, nsym] = lp.dims;
    (M.stats = M.stats || []).push({ audio: x.length / SR, ms: Math.round(performance.now() - t0) });
    return root.TaleenTajweed.ctcDecode(lp.data, frames, nsym, M.phonemes, y.length / SR, LEAD);
  }

  /* ------------------------------------------------ الميكروفون + تقطيع عند الوقفات */
  // opts: onChunk(Float32Array, t0) ، onLevel(rms) ، minSpeech ثواني ، pause ثواني
  async function startMic(opts) {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const AC = root.AudioContext || root.webkitAudioContext;
    const ctx = new AC({ sampleRate: SR });
    try { if (ctx.state === 'suspended') await ctx.resume(); } catch { /* */ }
    const src = ctx.createMediaStreamSource(stream);
    const node = ctx.createScriptProcessor(4096, 1, 1);
    const pauseS = opts.pause || 0.6, maxS = opts.max || 24, minS = opts.minSpeech || 0.8;
    let buf = [], len = 0, silent = 0, voiced = 0, noise = 0.004, total = 0, t0 = 0;
    const all = opts.keep ? [] : null;
    const flush = () => {
      if (voiced >= minS * SR) { const x = new Float32Array(len); let o = 0; for (const b of buf) { x.set(b, o); o += b.length; } opts.onChunk(x, t0); }
      buf = []; len = 0; silent = 0; voiced = 0; t0 = total / SR;
    };
    node.onaudioprocess = (e) => {
      const d = new Float32Array(e.inputBuffer.getChannelData(0));
      if (all) all.push(d);
      let s = 0; for (let i = 0; i < d.length; i++) s += d[i] * d[i];
      const rms = Math.sqrt(s / d.length);
      if (rms < noise * 2.5) noise = noise * 0.95 + rms * 0.05; // مستوى الضوضاء بيتعلّم من السكوت
      const speech = rms > Math.max(0.012, noise * 3);
      if (opts.onLevel) opts.onLevel(rms, speech);
      if (speech) { voiced += d.length; silent = 0; } else silent += d.length;
      if (len || speech) { buf.push(d); len += d.length; } else t0 = (total + d.length) / SR;
      total += d.length;
      if ((len && silent >= pauseS * SR && voiced > 0) || len >= maxS * SR) flush();
    };
    src.connect(node); node.connect(ctx.destination);
    return {
      stop() { try { flush(); } catch { /* */ } try { node.disconnect(); src.disconnect(); } catch { /* */ } stream.getTracks().forEach((t) => t.stop()); try { ctx.close(); } catch { /* */ } },
      audio() { if (!all) return null; let n = 0; for (const b of all) n += b.length; const x = new Float32Array(n); let o = 0; for (const b of all) { x.set(b, o); o += b.length; } return x; },
    };
  }

  // WAV 16 بت من الصوت (للحفظ أو الرفع للمحفّظ)
  function wav(x) {
    const b = new ArrayBuffer(44 + x.length * 2), v = new DataView(b);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + x.length * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, x.length * 2, true);
    for (let i = 0; i < x.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x[i])) * 32767, true);
    return new Blob([b], { type: 'audio/wav' });
  }

  root.TaleenHear = { logMel, loadModel, hearChunk, startMic, wav, SR, model: M };
  if (typeof module !== 'undefined') module.exports = root.TaleenHear;
})(typeof window !== 'undefined' ? window : globalThis);
