package com.mohamedgamal.taleen;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * تالين — التحديث التلقائي لواجهة التطبيق من غير APK جديد.
 * prepare: ينزّل ota.txt وتوقيعه من الخادم، ويتأكد إنه موقّع بنفس مفتاح التطبيق، ويجهّز مجلد الواجهة الجديدة.
 * activate: يشغّل الواجهة الجاهزة. ready: الواجهة الجديدة اشتغلت تمام.
 * لو الواجهة الجديدة ما قالتش ready قبل ما التطبيق يتقفل، أول فتحة بعدها بترجع للواجهة اللي قبلها.
 */
@CapacitorPlugin(name = "TaleenUpdate")
public class TaleenUpdatePlugin extends Plugin {
    /** مستوى الجزء الأصلي (الأندرويد) — يزيد لما نضيف حاجة أصلية جديدة، ومعاه native/android/MIN_NATIVE. */
    public static final int NATIVE_LEVEL = 1;

    private static final String P = "TaleenOta";
    private static final String CAP = "CapWebViewSettings", CAP_PATH = "serverBasePath";
    private final AtomicBoolean busy = new AtomicBoolean(false);

    private SharedPreferences prefs() { return getContext().getSharedPreferences(P, Context.MODE_PRIVATE); }
    private File root() { return new File(getContext().getFilesDir(), "ota"); }

    private void persistPath(String path) {
        getContext().getSharedPreferences(CAP, Context.MODE_PRIVATE).edit().putString(CAP_PATH, path == null ? "" : path).apply();
    }

    @Override
    public void load() {
        SharedPreferences p = prefs();
        if (p.getBoolean("pending", false)) {
            // الواجهة اللي اتفعّلت آخر مرة ما أكدتش إنها اشتغلت: نرجع للي قبلها
            String prev = p.getString("prev", "");
            boolean back = prev != null && !prev.isEmpty() && new File(prev).isDirectory();
            persistPath(back ? prev : "");
            p.edit().putBoolean("pending", false).putInt("bad", p.getInt("activeWeb", 0))
                .putInt("activeWeb", back ? p.getInt("prevWeb", 0) : 0).putInt("prepared", 0).apply();
        }
    }

    private PublicKey appKey() throws Exception {
        Context c = getContext(); PackageManager pm = c.getPackageManager();
        android.content.pm.Signature[] sigs;
        if (Build.VERSION.SDK_INT >= 28) {
            PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
            sigs = pi.signingInfo.getApkContentsSigners();
        } else {
            //noinspection deprecation
            PackageInfo pi = pm.getPackageInfo(c.getPackageName(), PackageManager.GET_SIGNATURES);
            //noinspection deprecation
            sigs = pi.signatures;
        }
        if (sigs == null || sigs.length == 0) throw new IOException("لا توقيع للتطبيق");
        return CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(sigs[0].toByteArray())).getPublicKey();
    }

    private long versionCode() {
        try {
            PackageInfo pi = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            //noinspection deprecation
            return Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        } catch (Exception e) { return 0; }
    }

    @PluginMethod
    public void info(PluginCall call) {
        SharedPreferences p = prefs(); JSObject r = new JSObject();
        r.put("nativeLevel", NATIVE_LEVEL); r.put("versionCode", versionCode());
        r.put("prepared", p.getInt("prepared", 0)); r.put("activeWeb", p.getInt("activeWeb", 0));
        r.put("bad", p.getInt("bad", 0)); r.put("busy", busy.get());
        call.resolve(r);
    }

    @PluginMethod
    public void prepare(final PluginCall call) {
        final String base = call.getString("url", "");
        final int current = call.getInt("current", 0);
        if (base == null || !base.startsWith("https://") || !base.endsWith("/")) { call.reject("عنوان التحديث غير صحيح"); return; }
        if (!busy.compareAndSet(false, true)) { JSObject r = new JSObject(); r.put("status", "busy"); call.resolve(r); return; }
        new Thread(() -> {
            File tmp = null;
            try {
                long t = System.currentTimeMillis();
                byte[] txt = OtaCore.fetch(base + "ota.txt?t=" + t, 512 * 1024);
                byte[] sig = OtaCore.fetch(base + "ota.sig?t=" + t, 4096);
                if (!OtaCore.verify(txt, sig, appKey())) throw new IOException("ملف التحديث غير موقّع بمفتاح تالين");
                OtaCore.Manifest m = OtaCore.parse(OtaCore.utf8(txt));
                JSObject r = new JSObject(); r.put("web", m.web); r.put("minNative", m.minNative);
                SharedPreferences p = prefs();
                if (m.minNative > NATIVE_LEVEL) { r.put("status", "native"); call.resolve(r); return; }
                if (m.web <= current || m.web == p.getInt("bad", 0)) { r.put("status", "none"); call.resolve(r); return; }
                File dir = new File(root(), String.valueOf(m.web));
                if (m.web == p.getInt("prepared", 0) && new File(dir, "index.html").isFile()) { r.put("status", "ready"); call.resolve(r); return; }
                tmp = new File(root(), m.web + ".tmp"); OtaCore.deleteTree(tmp);
                if (!tmp.mkdirs()) throw new IOException("تعذّر إنشاء مجلد التحديث");
                List<OtaCore.Source> src = new ArrayList<>();
                final String active = getBridge() != null ? getBridge().getServerBasePath() : null;
                if (active != null && active.startsWith("/")) src.add((path) -> { File f = new File(active, path); return f.isFile() ? new java.io.FileInputStream(f) : null; });
                src.add((path) -> { try { return getContext().getAssets().open("public/" + path); } catch (IOException e) { return null; } });
                OtaCore.build(m, base, tmp, src, (d, n) -> { JSObject e = new JSObject(); e.put("done", d); e.put("total", n); notifyListeners("progress", e); });
                OtaCore.deleteTree(dir);
                if (!tmp.renameTo(dir)) throw new IOException("تعذّر حفظ التحديث");
                tmp = null;
                p.edit().putInt("prepared", m.web).apply();
                r.put("status", "ready"); call.resolve(r);
            } catch (Exception e) {
                call.reject(e.getMessage() == null ? "تعذّر تجهيز التحديث" : e.getMessage());
            } finally {
                if (tmp != null) OtaCore.deleteTree(tmp);
                busy.set(false);
            }
        }).start();
    }

    @PluginMethod
    public void activate(PluginCall call) {
        SharedPreferences p = prefs(); int web = p.getInt("prepared", 0);
        File dir = new File(root(), String.valueOf(web));
        if (web <= 0 || !new File(dir, "index.html").isFile()) { call.reject("لا يوجد تحديث جاهز"); return; }
        String prev = getBridge().getServerBasePath();
        p.edit().putString("prev", prev != null && prev.startsWith("/") ? prev : "").putInt("prevWeb", p.getInt("activeWeb", 0))
            .putInt("activeWeb", web).putInt("prepared", 0).putBoolean("pending", true).commit();
        persistPath(dir.getAbsolutePath());
        call.resolve();
        getBridge().executeOnMainThread(() -> getBridge().setServerBasePath(dir.getAbsolutePath()));
    }

    @PluginMethod
    public void ready(PluginCall call) {
        SharedPreferences p = prefs();
        p.edit().putBoolean("pending", false).apply();
        // نشيل المجلدات القديمة ونسيب الحالية واللي قبلها والجاهزة
        File[] k = root().listFiles();
        if (k != null) for (File f : k) {
            String n = f.getName();
            if (n.equals(String.valueOf(p.getInt("activeWeb", 0))) || n.equals(String.valueOf(p.getInt("prepared", 0))) || f.getAbsolutePath().equals(p.getString("prev", ""))) continue;
            if (!busy.get()) OtaCore.deleteTree(f);
        }
        call.resolve();
    }

    /** للمطوّر: الرجوع للواجهة اللي جوه التطبيق نفسه. */
    @PluginMethod
    public void reset(PluginCall call) {
        prefs().edit().putBoolean("pending", false).putInt("activeWeb", 0).putInt("prepared", 0).putInt("bad", 0).putString("prev", "").commit();
        persistPath("");
        call.resolve();
        getBridge().executeOnMainThread(() -> getBridge().setServerAssetPath("public"));
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String u = call.getString("url", "");
        if (u == null || !u.startsWith("https://")) { call.reject("رابط غير صحيح"); return; }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u)); i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i); call.resolve();
    }
}
