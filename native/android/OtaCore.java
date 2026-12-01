package com.mohamedgamal.taleen;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.PublicKey;
import java.security.Signature;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * تالين — قلب التحديث التلقائي (جافا عادية من غير أندرويد عشان تتجرّب لوحدها).
 * ملف ota.txt موقّع بمفتاح توقيع التطبيق نفسه، وفيه رقم إصدار الواجهة وبصمة كل ملف.
 * الملف اللي بصمته مطابقة بيتنسخ من الموبايل، والمختلف بس هو اللي بيتنزّل.
 */
public final class OtaCore {
    private OtaCore() {}

    public static final class Entry {
        public final String sha, path; public final long size;
        Entry(String sha, long size, String path) { this.sha = sha; this.size = size; this.path = path; }
    }

    public static final class Manifest {
        public int web = -1, minNative = -1;
        public final List<Entry> files = new ArrayList<>();
    }

    /** مصدر محلي للملفات (الواجهة الحالية أو اللي جوه التطبيق). يرجّع null لو الملف مش موجود. */
    public interface Source { InputStream open(String path) throws IOException; }

    public interface Progress { void step(int done, int total); }

    private static final Pattern SAFE = Pattern.compile("^[A-Za-z0-9_\\-][A-Za-z0-9_\\-./]*$");
    private static final Pattern HEX = Pattern.compile("^[0-9a-f]{64}$");

    public static boolean safePath(String p) {
        if (p == null || p.length() > 200 || !SAFE.matcher(p).matches()) return false;
        for (String seg : p.split("/")) if (seg.isEmpty() || seg.equals(".") || seg.equals("..")) return false;
        return true;
    }

    public static Manifest parse(String text) throws IOException {
        String[] lines = text.replace("\r", "").split("\n");
        if (lines.length < 3 || !lines[0].equals("taleen-ota 1")) throw new IOException("ملف التحديث غير معروف");
        Manifest m = new Manifest();
        for (int i = 1; i < lines.length; i++) {
            String l = lines[i].trim(); if (l.isEmpty()) continue;
            String[] p = l.split(" ");
            if (p.length == 2 && p[0].equals("web")) m.web = Integer.parseInt(p[1]);
            else if (p.length == 2 && p[0].equals("native")) m.minNative = Integer.parseInt(p[1]);
            else if (p.length == 3 && HEX.matcher(p[0]).matches() && safePath(p[2])) m.files.add(new Entry(p[0], Long.parseLong(p[1]), p[2]));
            else throw new IOException("سطر غير سليم في ملف التحديث: " + i);
        }
        if (m.web <= 0 || m.minNative <= 0 || m.files.isEmpty()) throw new IOException("ملف التحديث ناقص");
        boolean index = false; for (Entry e : m.files) if (e.path.equals("index.html")) index = true;
        if (!index) throw new IOException("ملف التحديث من غير index.html");
        return m;
    }

    public static boolean verify(byte[] data, byte[] sig, PublicKey key) {
        try { Signature s = Signature.getInstance("SHA256withRSA"); s.initVerify(key); s.update(data); return s.verify(sig); }
        catch (Exception e) { return false; }
    }

    static String hex(byte[] b) { StringBuilder sb = new StringBuilder(); for (byte x : b) sb.append(String.format("%02x", x)); return sb.toString(); }

    /** ينسخ من in إلى out ويرجّع بصمة SHA-256؛ يقف لو الحجم عدّى max. */
    static String copyHash(InputStream in, File out, long max) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            File parent = out.getParentFile(); if (parent != null && !parent.isDirectory() && !parent.mkdirs()) throw new IOException("تعذّر إنشاء مجلد");
            long n = 0; byte[] buf = new byte[65536]; int r;
            try (OutputStream o = new FileOutputStream(out)) {
                while ((r = in.read(buf)) > 0) { n += r; if (n > max) throw new IOException("ملف أكبر من المتوقع"); md.update(buf, 0, r); o.write(buf, 0, r); }
            }
            return hex(md.digest());
        } catch (java.security.NoSuchAlgorithmException e) { throw new IOException(e); }
        finally { in.close(); }
    }

    public static byte[] fetch(String url, int max) throws IOException {
        HttpURLConnection c = open(url);
        try (InputStream in = c.getInputStream()) {
            java.io.ByteArrayOutputStream o = new java.io.ByteArrayOutputStream(); byte[] buf = new byte[16384]; int r;
            while ((r = in.read(buf)) > 0) { o.write(buf, 0, r); if (o.size() > max) throw new IOException("الرد أكبر من المتوقع"); }
            return o.toByteArray();
        } finally { c.disconnect(); }
    }

    static HttpURLConnection open(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(20000); c.setReadTimeout(60000); c.setUseCaches(false);
        c.setRequestProperty("Cache-Control", "no-cache");
        int code = c.getResponseCode();
        if (code != 200) { c.disconnect(); throw new IOException("الخادم رد بـ " + code + " على " + url); }
        return c;
    }

    /** يبني مجلد الواجهة الجديدة كاملًا في target. أي ملف بصمته غلط يوقف كل حاجة. */
    public static void build(Manifest m, String baseUrl, File target, List<Source> sources, Progress pr) throws IOException {
        int done = 0;
        for (Entry e : m.files) {
            File out = new File(target, e.path); File tmp = new File(target, e.path + ".part");
            boolean ok = false;
            for (Source s : sources) {
                InputStream in; try { in = s.open(e.path); } catch (IOException x) { in = null; }
                if (in == null) continue;
                if (e.sha.equals(copyHash(in, tmp, e.size))) { ok = true; break; }
            }
            if (!ok) {
                HttpURLConnection c = open(baseUrl + e.path + "?v=" + m.web);
                try { if (!e.sha.equals(copyHash(c.getInputStream(), tmp, e.size))) throw new IOException("بصمة الملف مش مطابقة: " + e.path); }
                finally { c.disconnect(); }
            }
            if (out.exists() && !out.delete()) throw new IOException("تعذّر استبدال " + e.path);
            if (!tmp.renameTo(out)) throw new IOException("تعذّر حفظ " + e.path);
            done++; if (pr != null) pr.step(done, m.files.size());
        }
    }

    public static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        File[] k = f.listFiles(); if (k != null) for (File x : k) deleteTree(x);
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    public static String utf8(byte[] b) { return new String(b, StandardCharsets.UTF_8); }
}
