<?php
/* تالين — واجهة البرمجة: كل الطلبات تأتي إلى api.php?r=اسم.الطلب وتعود بصيغة JSON */
declare(strict_types=1);
require __DIR__ . '/lib/core.php';
require __DIR__ . '/lib/extra.php';
require __DIR__ . '/lib/live.php';

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Authorization, Content-Type');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('X-Content-Type-Options: nosniff');
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') exit;

$r = (string) ($_GET['r'] ?? arg('r', ''));
if (!cfg()) { if ($r === 'pay.return') { header('Location: panel/'); exit; } fail('المنصة لم تُثبَّت بعد. افتح install.php', 503); }

const DAY = 86400;
try { migrate(); } catch (Throwable $e) { if ($r !== 'ping') fail('تعذّرت ترقية قاعدة البيانات بعد التحديث: ' . $e->getMessage(), 500); }
date_default_timezone_set(setting('timezone', 'Africa/Cairo') ?: 'Africa/Cairo');
/* الطلاب الذين يراهم المحفّظ أو المدير */
function my_student_ids(array $me): array {
    if ($me['role'] === 'admin') return array_map('intval', array_column(all("SELECT id FROM users WHERE inst_id = ? AND role = 'student' AND active = 1", [$me['inst_id']]), 'id'));
    $ids = my_halaqa_ids($me) ?: [0];
    return array_map('intval', array_column(all("SELECT id FROM users WHERE role = 'student' AND active = 1 AND halaqa_id IN (" . implode(',', $ids) . ')'), 'id'));
}
function month_range(string $m): array {
    if (!preg_match('/^(\d{4})-(\d{2})$/', $m, $x) || (int) $x[2] < 1 || (int) $x[2] > 12) $m = date('Y-m');
    $from = strtotime("$m-01 00:00:00"); return [$m, $from, strtotime('+1 month', $from)];
}
function login_norm(string $s): string {
    $s = trim($s);
    return preg_match('/[A-Za-z]/', $s) ? strtolower(preg_replace('/[^A-Za-z0-9_.]/', '', $s)) : phone_norm($s);
}
function ints(array $rows, array $keys): array {
    return array_map(function ($r) use ($keys) { foreach ($keys as $k) if (isset($r[$k])) $r[$k] = (int) $r[$k]; return $r; }, $rows);
}
function student_stats(int $sid): array {
    $since = now() - 7 * DAY;
    $w = one('SELECT COUNT(*) n, AVG(pct) avg, SUM(words) words, MAX(t) last FROM sessions WHERE student_id = ? AND t >= ?', [$sid, $since]);
    $tot = one('SELECT COUNT(*) n, AVG(pct) avg, MAX(t) last FROM sessions WHERE student_id = ?', [$sid]);
    return ['week_sessions' => (int) $w['n'], 'week_avg' => (int) round((float) $w['avg']), 'week_words' => (int) $w['words'],
        'sessions' => (int) $tot['n'], 'avg' => (int) round((float) $tot['avg']), 'last' => (int) $tot['last']];
}
function sname(int $s): string {
    static $m = null;
    if ($m === null) { $j = @file_get_contents(__DIR__ . '/panel/meta.json'); $m = $j ? array_column(json_decode($j, true)['surahs'], 'name', 'n') : []; }
    return $m[$s] ?? "سورة $s";
}
function report_text(array $s): string {
    $st = student_stats((int) $s['id']);
    $last = all('SELECT s, a1, a2, pct, grade FROM sessions WHERE student_id = ? ORDER BY t DESC LIMIT 5', [$s['id']]);
    $txt = "تقرير تالين الأسبوعي — {$s['name']}\n";
    $txt .= "جلسات التسميع هذا الأسبوع: {$st['week_sessions']}\nمتوسط الإتقان: {$st['week_avg']}٪\nعدد الكلمات المسمّعة: {$st['week_words']}\n";
    if ($last) { $txt .= "آخر التسميعات:\n"; foreach ($last as $l) $txt .= '- ' . sname((int) $l['s']) . " {$l['a1']}–{$l['a2']}: {$l['grade']} ({$l['pct']}٪)\n"; }
    $pend = (int) val('SELECT COUNT(*) FROM assignments a WHERE (a.student_id = ? OR a.halaqa_id = ?) AND NOT EXISTS (SELECT 1 FROM assignment_done d WHERE d.assignment_id = a.id AND d.student_id = ?)', [$s['id'], $s['halaqa_id'] ?? 0, $s['id']]);
    if ($pend) $txt .= "أوراد لم تُنجز بعد: $pend\n";
    return $txt;
}
function new_user(int $inst, string $role, string $name, string $login, string $pass, ?int $halaqa = null): array {
    if ($login === '') $login = 't' . random_int(100000, 999999);
    $login = login_norm($login);
    if (strlen($login) < 4) fail('رقم الهاتف أو اسم الدخول قصير');
    if (val('SELECT 1 FROM users WHERE phone = ?', [$login])) fail('هذا الرقم أو اسم الدخول مسجّل من قبل');
    if ($pass === '') $pass = (string) random_int(100000, 999999);
    if (mb_strlen($pass) < 6) fail('كلمة المرور ستة أحرف على الأقل');
    $id = ins('users', ['inst_id' => $inst ?: null, 'role' => $role, 'name' => $name, 'phone' => $login, 'pass' => password_hash($pass, PASSWORD_DEFAULT), 'halaqa_id' => $halaqa, 'created' => now()]);
    return ['id' => $id, 'login' => $login, 'pass' => $pass];
}
function my_halaqa_ids(array $me): array {
    if ($me['role'] === 'admin') return array_map('intval', array_column(all('SELECT id FROM halaqat WHERE inst_id = ?', [$me['inst_id']]), 'id'));
    if ($me['role'] === 'teacher') return array_map('intval', array_column(all('SELECT id FROM halaqat WHERE teacher_id = ?', [$me['id']]), 'id'));
    return [];
}
function dev_only(): array {
    $u = me(); if ($u['role'] !== 'dev' || !empty($u['_imp'])) fail('طلب غير معروف', 404); // لا يكشف وجود الباب لغير المطوّر
    return $u;
}
/* ------------------------------------------------ 2.5.0: تحديث تطبيق الأندرويد (APK) من لوحة المطوّر */
const APK_DIR = T_ROOT . '/www/app';
function apk_info(): array { $a = json_decode((string) setting('app_apk', ''), true); return is_array($a) && !empty($a['code']) && is_file(APK_DIR . '/taleen.apk') ? $a : []; }
function site_base(): string {
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') || (int) ($_SERVER['SERVER_PORT'] ?? 0) === 443;
    $dir = rtrim(str_replace('\\', '/', dirname(dirname($_SERVER['SCRIPT_NAME'] ?? '/server/api.php'))), '/');
    return ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . $dir;
}
function apk_public(): array {
    $a = apk_info(); if (!$a) return ['code' => 0];
    return ['code' => (int) $a['code'], 'name' => (string) ($a['name'] ?? ''), 'notes' => (string) ($a['notes'] ?? ''), 'force' => !empty($a['force']), 'size' => (int) $a['size'], 't' => (int) $a['t'], 'url' => site_base() . '/www/app/taleen.apk?v=' . (int) $a['code']];
}
/* يتأكد إن الملف تطبيق أندرويد ويحطه مكان القديم */
function apk_install(string $tmp, int $code, string $name, string $notes, bool $force, string $src): array {
    if ($code < 1 || $code > 2000000000) fail('رقم إصدار التطبيق (versionCode) غير صحيح');
    $size = (int) @filesize($tmp);
    if ($size < 100000 || $size > 150 * 1048576) fail('حجم الملف غير منطقي لتطبيق أندرويد');
    if (!class_exists('ZipArchive')) fail('الاستضافة لا تدعم ZipArchive');
    $z = new ZipArchive();
    if ($z->open($tmp) !== true) fail('الملف ليس تطبيق أندرويد (APK) سليمًا');
    $okApk = $z->locateName('AndroidManifest.xml') !== false && $z->locateName('classes.dex') !== false;
    $z->close();
    if (!$okApk) fail('الملف ليس تطبيق أندرويد (APK) سليمًا');
    if (!is_dir(APK_DIR) && !@mkdir(APK_DIR, 0755, true)) fail('تعذّر إنشاء مجلد www/app');
    @file_put_contents(APK_DIR . '/.htaccess', "AddType application/vnd.android.package-archive .apk\nOptions -Indexes\n<IfModule mod_headers.c>\n  Header set Cache-Control \"no-cache\"\n</IfModule>\n");
    $dest = APK_DIR . '/taleen.apk';
    if (!@copy($tmp, $dest . '.part') || !@rename($dest . '.part', $dest)) { @unlink($dest . '.part'); fail('تعذّر حفظ ملف التطبيق على الاستضافة'); }
    $a = ['code' => $code, 'name' => mb_substr(trim($name), 0, 40), 'notes' => mb_substr(trim($notes), 0, 1500), 'force' => $force, 'size' => $size, 'sha' => hash_file('sha256', $dest), 't' => now(), 'src' => $src];
    set_setting('app_apk', json_encode($a, JSON_UNESCAPED_UNICODE));
    return $a;
}
function http_get(string $url, ?string $saveTo = null, int $timeout = 30): string {
    if (!function_exists('curl_init')) fail('الاستضافة لا تدعم cURL');
    $c = curl_init($url); $fh = null;
    curl_setopt_array($c, [CURLOPT_FOLLOWLOCATION => true, CURLOPT_MAXREDIRS => 5, CURLOPT_TIMEOUT => $timeout, CURLOPT_CONNECTTIMEOUT => 15, CURLOPT_USERAGENT => 'taleen-server', CURLOPT_HTTPHEADER => ['Accept: application/vnd.github+json, application/octet-stream']]);
    if ($saveTo) { $fh = fopen($saveTo, 'wb'); curl_setopt($c, CURLOPT_FILE, $fh); } else curl_setopt($c, CURLOPT_RETURNTRANSFER, true);
    $r = curl_exec($c); $code = (int) curl_getinfo($c, CURLINFO_RESPONSE_CODE); $err = curl_error($c); curl_close($c); if ($fh) fclose($fh);
    if ($r === false || $code !== 200) fail('تعذّر الاتصال بـ GitHub' . ($err ? ": $err" : " (رد بـ $code)"));
    return $saveTo ? '' : (string) $r;
}

/* تطبيق ملف تحديث: الملفات في الـzip على طول (server/ وwww/ ...)، ومعها server/lib/manifest.json.
   لا يُكتب ملف التثبيت ولا مجلد data، وتُحفظ نسخة من كل ملف قبل استبداله في data/backups */
function apply_update(string $zipPath): array {
    $z = new ZipArchive();
    if ($z->open($zipPath) !== true) fail('الملف ليس zip سليمًا');
    $man = json_decode((string) $z->getFromName('server/lib/manifest.json'), true);
    if (!is_array($man) || ($man['app'] ?? '') !== 'taleen') { $z->close(); fail('هذا ليس ملف تحديث لتالين (لا يوجد server/lib/manifest.json في أوله). تأكد أن الملفات في الـzip على طول من غير فولدر.'); }
    $list = []; $skipped = [];
    for ($i = 0; $i < $z->numFiles; $i++) {
        $n = str_replace('\\', '/', (string) $z->getNameIndex($i));
        if ($n === '' || str_ends_with($n, '/')) continue;
        if (str_contains($n, '..') || str_starts_with($n, '/') || preg_match('/^[A-Za-z]:/', $n)) { $z->close(); fail("مسار غير مسموح في الملف: $n"); }
        if ((str_starts_with($n, 'server/data/') && $n !== 'server/data/.htaccess') || $n === 'server/install.php') { $skipped[] = $n; continue; }
        $list[$i] = $n;
    }
    if (!$list) { $z->close(); fail('ملف التحديث فارغ'); }
    // نسخة احتياطية من الملفات التي ستُستبدل
    @mkdir(T_DATA . '/backups', 0755, true);
    $bk = T_DATA . '/backups/before-' . preg_replace('/[^0-9.]/', '', (string) ($man['version'] ?? '')) . '-' . date('Ymd-His') . '.zip';
    $b = new ZipArchive();
    if ($b->open($bk, ZipArchive::CREATE) === true) { foreach ($list as $n) if (is_file(T_ROOT . '/' . $n)) $b->addFile(T_ROOT . '/' . $n, $n); $b->close(); } else $bk = '';
    $written = 0; $failed = [];
    foreach ($list as $i => $n) {
        $dest = T_ROOT . '/' . $n; $dir = dirname($dest);
        if (!is_dir($dir) && !@mkdir($dir, 0755, true)) { $failed[] = $n; continue; }
        $data = $z->getFromIndex($i);
        if ($data === false || @file_put_contents($dest . '.tmp-up', $data) === false || !@rename($dest . '.tmp-up', $dest)) { @unlink($dest . '.tmp-up'); $failed[] = $n; continue; }
        $written++;
    }
    $z->close();
    if (function_exists('opcache_reset')) @opcache_reset();
    $mig = [];
    if (!$failed) { try { $mig = migrate(); } catch (Throwable $e) { $failed[] = 'ترقية قاعدة البيانات: ' . $e->getMessage(); } }
    return ['version' => $man['version'] ?? '', 'written' => $written, 'failed' => $failed, 'skipped' => $skipped, 'backup' => $bk ? basename($bk) : '', 'migrated' => count($mig)];
}
function check_halaqa(array $me, int $hid): array {
    $h = one('SELECT * FROM halaqat WHERE id = ?', [$hid]);
    if (!$h || !in_array($hid, my_halaqa_ids($me), true)) fail('الحلقة غير موجودة أو ليست ضمن صلاحيتك', 403);
    return $h;
}

switch ($r) {
/* ================================================================ عام */
case 'ping': out(['ok' => true, 'name' => setting('site_name', 'تالين'), 'version' => T_VERSION, 'paymob' => paymob_ready()]);

case 'auth.login': {
    $ip = $_SERVER['REMOTE_ADDR'] ?? '';
    q("DELETE FROM login_fail WHERE t < ? AND ip NOT LIKE 'reg:%'", [now() - 900]);
    if ((int) val('SELECT COUNT(*) FROM login_fail WHERE ip = ?', [$ip]) >= 10) fail('محاولات كثيرة. انتظر ربع ساعة ثم حاول.', 429);
    $u = one('SELECT * FROM users WHERE phone = ?', [login_norm(need('phone'))]);
    if (!$u || !password_verify((string) arg('pass', ''), $u['pass'])) { ins('login_fail', ['ip' => $ip, 't' => now()]); fail('رقم الهاتف أو كلمة المرور غير صحيحة', 401); }
    if (!$u['active']) fail('هذا الحساب موقوف. راجع إدارة مؤسستك.', 403);
    out(['ok' => true, 'token' => issue_token((int) $u['id']), 'user' => public_user($u)]);
}
case 'auth.logout': { $t = bearer(); if ($t) q('DELETE FROM tokens WHERE token = ?', [token_hash($t)]); out(['ok' => true]); }
case 'auth.me': {
    $u = me(); $res = ['ok' => true, 'user' => public_user($u)];
    if ($u['inst_id']) { if ($u['role'] === 'admin' && !is_imp()) check_expiry((int) $u['inst_id']); $res['inst'] = one('SELECT id, name, kind, city FROM institutions WHERE id = ?', [$u['inst_id']]); $res['status'] = inst_status((int) $u['inst_id']); }
    if ($u['halaqa_id']) $res['halaqa'] = one('SELECT h.id, h.name, h.riwaya, u.name teacher FROM halaqat h LEFT JOIN users u ON u.id = h.teacher_id WHERE h.id = ?', [$u['halaqa_id']]);
    $res['unseen'] = (int) val('SELECT COUNT(*) FROM notices WHERE user_id = ? AND seen = 0', [$u['id']]);
    out($res);
}
case 'auth.password': {
    $u = me();
    if (!password_verify((string) arg('old', ''), $u['pass'])) fail('كلمة المرور الحالية غير صحيحة');
    $n = (string) arg('new', ''); if (mb_strlen($n) < 6) fail('كلمة المرور الجديدة ستة أحرف على الأقل');
    upd('users', ['pass' => password_hash($n, PASSWORD_DEFAULT)], 'id = ?', [$u['id']]);
    q('DELETE FROM tokens WHERE user_id = ? AND token <> ?', [$u['id'], token_hash(bearer())]);
    out(['ok' => true]);
}
/* تسجيل مؤسسة جديدة بفترة تجربة مجانية */
case 'auth.register': {
    if (setting('open_register', '1') !== '1') fail('التسجيل مغلق. تواصل مع إدارة تالين.', 403);
    $rip = 'reg:' . ($_SERVER['REMOTE_ADDR'] ?? '');
    q('DELETE FROM login_fail WHERE ip = ? AND t < ?', [$rip, now() - 3600]);
    if ((int) val('SELECT COUNT(*) FROM login_fail WHERE ip = ?', [$rip]) >= 5) fail('سُجّلت مؤسسات كثيرة من هذا الجهاز. حاول بعد ساعة.', 429);
    $name = need('inst_name'); $admin = need('name');
    db()->beginTransaction();
    $trial = (int) setting('trial_days', '14'); $seats = (int) setting('trial_seats', '10');
    $iid = ins('institutions', ['name' => $name, 'kind' => (string) arg('kind', 'مؤسسة'), 'city' => (string) arg('city', ''), 'phone' => phone_norm(need('phone')),
        'seats' => $seats, 'expires' => now() + $trial * DAY, 'plan' => 'تجربة مجانية', 'settings' => '{}', 'created' => now()]);
    $u = new_user($iid, 'admin', $admin, need('phone'), need('pass'));
    db()->commit();
    ins('login_fail', ['ip' => $rip, 't' => now()]);
    $owner = val("SELECT id FROM users WHERE role = 'owner' ORDER BY id LIMIT 1");
    if ($owner) notify((int) $owner, "مؤسسة جديدة سجّلت: $name ({$u['login']})");
    $user = one('SELECT * FROM users WHERE id = ?', [$u['id']]);
    out(['ok' => true, 'token' => issue_token($u['id']), 'user' => public_user($user)]);
}
case 'plans': out(['ok' => true, 'plans' => ints(all('SELECT id, name, seats, months, price FROM plans WHERE active = 1 ORDER BY price'), ['id', 'seats', 'months', 'price']), 'paymob' => paymob_ready()]);
case 'cert.verify': {
    $c = one('SELECT c.code, c.title, c.detail, c.created, u.name student, i.name inst FROM certificates c JOIN users u ON u.id = c.student_id JOIN institutions i ON i.id = c.inst_id WHERE c.code = ?', [strtoupper(need('code'))]);
    if (!$c) fail('لا توجد شهادة بهذا الرمز', 404);
    out(['ok' => true, 'cert' => $c]);
}
case 'notices': {
    $u = me();
    $n = all('SELECT id, text, created, seen FROM notices WHERE user_id = ? ORDER BY id DESC LIMIT 50', [$u['id']]);
    if (!is_imp()) q('UPDATE notices SET seen = 1 WHERE user_id = ?', [$u['id']]);
    out(['ok' => true, 'notices' => ints($n, ['id', 'created', 'seen'])]);
}

/* ================================================================ مالك المنصة */
case 'owner.dashboard': {
    role('owner');
    out(['ok' => true,
        'institutions' => (int) val('SELECT COUNT(*) FROM institutions'),
        'active' => (int) val('SELECT COUNT(*) FROM institutions WHERE active = 1 AND expires > ?', [now()]),
        'students' => (int) val("SELECT COUNT(*) FROM users WHERE role = 'student'"),
        'sessions_week' => (int) val('SELECT COUNT(*) FROM sessions WHERE t > ?', [now() - 7 * DAY]),
        'revenue' => (int) val("SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid'"),
        'revenue_month' => (int) val("SELECT COALESCE(SUM(amount),0) FROM payments WHERE status = 'paid' AND paid_at > ?", [now() - 30 * DAY]),
        'codes_free' => (int) val('SELECT COUNT(*) FROM codes WHERE used_inst IS NULL'),
        'expiring' => (function () {
            $out = [];
            foreach (all("SELECT i.id, i.name, i.expires, i.active, (SELECT u.phone FROM users u WHERE u.inst_id = i.id AND u.role = 'admin' ORDER BY u.id LIMIT 1) admin_phone FROM institutions i WHERE i.expires < ? AND i.expires > ? ORDER BY i.expires", [now() + 7 * DAY, now() - 7 * DAY]) as $i) {
                check_expiry((int) $i['id']);
                $out[] = ['id' => (int) $i['id'], 'name' => $i['name'], 'expires' => (int) $i['expires'], 'expired' => (int) $i['expires'] <= now(), 'days_left' => max(0, (int) ceil(((int) $i['expires'] - now()) / DAY)), 'admin_phone' => $i['admin_phone']];
            }
            return $out;
        })(),
    ]);
}
case 'owner.institutions': {
    role('owner');
    $rows = all("SELECT i.*, (SELECT COUNT(*) FROM users u WHERE u.inst_id = i.id AND u.role = 'student') students,
        (SELECT u.phone FROM users u WHERE u.inst_id = i.id AND u.role = 'admin' ORDER BY u.id LIMIT 1) admin_phone FROM institutions i ORDER BY i.id DESC");
    out(['ok' => true, 'institutions' => ints($rows, ['id', 'seats', 'expires', 'active', 'students', 'created'])]);
}
case 'owner.inst.update': {
    role('owner'); $id = (int) arg('id');
    $row = [];
    foreach (['seats', 'active'] as $k) if (arg($k) !== null) $row[$k] = (int) arg($k);
    if (arg('add_days') !== null) { $i = one('SELECT expires FROM institutions WHERE id = ?', [$id]); $row['expires'] = max(now(), (int) $i['expires']) + (int) arg('add_days') * DAY; }
    if (arg('plan') !== null) $row['plan'] = (string) arg('plan');
    upd('institutions', $row, 'id = ?', [$id]);
    out(['ok' => true, 'status' => inst_status($id)]);
}
case 'owner.plans': { role('owner'); out(['ok' => true, 'plans' => ints(all('SELECT * FROM plans ORDER BY active DESC, price'), ['id', 'seats', 'months', 'price', 'active'])]); }
case 'owner.plan.save': {
    role('owner');
    $row = ['name' => need('name'), 'seats' => max(1, (int) arg('seats')), 'months' => max(1, (int) arg('months')), 'price' => max(0, (int) arg('price')), 'active' => (int) arg('active', 1)];
    if ($id = (int) arg('id', 0)) upd('plans', $row, 'id = ?', [$id]); else $id = ins('plans', $row);
    out(['ok' => true, 'id' => $id]);
}
case 'owner.codes.make': {
    role('owner');
    $plan = one('SELECT * FROM plans WHERE id = ?', [(int) arg('plan_id')]);
    $seats = (int) arg('seats', $plan['seats'] ?? 0); $months = (int) arg('months', $plan['months'] ?? 0);
    if ($seats < 1 || $months < 1) fail('حدّد الباقة أو عدد الطلاب والمدة');
    $n = min(500, max(1, (int) arg('count', 1))); $made = [];
    for ($i = 0; $i < $n; $i++) {
        do { $c = 'TL-' . rand_code(4) . '-' . rand_code(4) . '-' . rand_code(4); } while (val('SELECT 1 FROM codes WHERE code = ?', [$c]));
        ins('codes', ['code' => $c, 'plan_id' => $plan['id'] ?? null, 'seats' => $seats, 'months' => $months, 'note' => (string) arg('note', ''), 'created' => now()]);
        $made[] = $c;
    }
    out(['ok' => true, 'codes' => $made, 'seats' => $seats, 'months' => $months]);
}
case 'owner.codes': {
    role('owner');
    $rows = all('SELECT c.*, i.name inst FROM codes c LEFT JOIN institutions i ON i.id = c.used_inst ORDER BY c.created DESC LIMIT 500');
    out(['ok' => true, 'codes' => ints($rows, ['seats', 'months', 'created', 'used_at', 'used_inst'])]);
}
case 'owner.code.delete': { role('owner'); q('DELETE FROM codes WHERE code = ? AND used_inst IS NULL', [need('code')]); out(['ok' => true]); }
case 'owner.payments': {
    role('owner');
    out(['ok' => true, 'payments' => ints(all('SELECT p.*, i.name inst, pl.name plan FROM payments p JOIN institutions i ON i.id = p.inst_id LEFT JOIN plans pl ON pl.id = p.plan_id ORDER BY p.id DESC LIMIT 300'), ['id', 'amount', 'created', 'paid_at'])]);
}
case 'owner.settings': {
    role('owner');
    $keys = ['site_name', 'base_url', 'open_register', 'trial_days', 'trial_seats', 'paymob_secret', 'paymob_public', 'paymob_hmac', 'paymob_integrations', 'paymob_email', 'support_phone', 'agora_app_id', 'agora_cert'];
    if (arg('save')) { foreach ($keys as $k) { $v = arg($k); if ($v === null || str_starts_with((string) $v, '••••')) continue; set_setting($k, trim((string) $v)); } }
    $s = []; foreach ($keys as $k) $s[$k] = setting($k);
    foreach (['paymob_secret', 'paymob_hmac', 'agora_cert'] as $k) $s[$k] = $s[$k] ? '••••' . substr($s[$k], -4) : '';
    out(['ok' => true, 'live_ready' => live_ready(), 'settings' => $s, 'webhook' => base_url() . '/api.php?r=pay.webhook', 'return' => base_url() . '/api.php?r=pay.return']);
}

/* ================================================================ مدير المؤسسة */
case 'inst.dashboard': {
    $me = role('admin'); $iid = (int) $me['inst_id']; $since = now() - 7 * DAY;
    out(['ok' => true, 'status' => inst_status($iid),
        'inst' => one('SELECT id, name, kind, city, phone FROM institutions WHERE id = ?', [$iid]),
        'teachers' => (int) val("SELECT COUNT(*) FROM users WHERE inst_id = ? AND role = 'teacher'", [$iid]),
        'halaqat' => (int) val('SELECT COUNT(*) FROM halaqat WHERE inst_id = ?', [$iid]),
        'week_sessions' => (int) val('SELECT COUNT(*) FROM sessions WHERE inst_id = ? AND t > ?', [$iid, $since]),
        'week_avg' => (int) round((float) val('SELECT AVG(pct) FROM sessions WHERE inst_id = ? AND t > ?', [$iid, $since])),
        'week_words' => (int) val('SELECT COALESCE(SUM(words),0) FROM sessions WHERE inst_id = ? AND t > ?', [$iid, $since]),
        'top_halaqat' => ints(all('SELECT h.id, h.name, COUNT(s.id) n, ROUND(AVG(s.pct)) avg FROM halaqat h LEFT JOIN users u ON u.halaqa_id = h.id LEFT JOIN sessions s ON s.student_id = u.id AND s.t > ?
            WHERE h.inst_id = ? GROUP BY h.id, h.name ORDER BY n DESC LIMIT 10', [$since, $iid]), ['id', 'n', 'avg']),
        'idle' => ints(all("SELECT u.id, u.name FROM users u WHERE u.inst_id = ? AND u.role = 'student' AND u.active = 1 AND NOT EXISTS (SELECT 1 FROM sessions s WHERE s.student_id = u.id AND s.t > ?) ORDER BY u.name LIMIT 50", [$iid, $since]), ['id']),
    ]);
}
case 'inst.update': {
    $me = role('admin');
    upd('institutions', array_filter(['name' => trim((string) arg('name', '')), 'city' => arg('city'), 'kind' => arg('kind')], fn($v) => $v !== null && $v !== ''), 'id = ?', [$me['inst_id']]);
    out(['ok' => true]);
}
case 'inst.users': {
    $me = role('admin', 'teacher');
    $role = (string) arg('role', 'student');
    if ($me['role'] === 'teacher' && $role === 'parent') {
        $ids = my_halaqa_ids($me) ?: [0];
        $rows = all("SELECT DISTINCT p.id, p.name, p.phone, p.role, p.halaqa_id, p.active, p.last_seen FROM users p JOIN parent_links l ON l.parent_id = p.id JOIN users s ON s.id = l.student_id
            WHERE p.role = 'parent' AND s.halaqa_id IN (" . implode(',', $ids) . ') ORDER BY p.name');
    } elseif ($me['role'] === 'teacher') {
        $ids = my_halaqa_ids($me) ?: [0];
        $rows = all("SELECT id, name, phone, role, halaqa_id, active, last_seen FROM users WHERE role = 'student' AND halaqa_id IN (" . implode(',', $ids) . ') ORDER BY name');
    } else $rows = all('SELECT id, name, phone, role, halaqa_id, active, last_seen FROM users WHERE inst_id = ? AND role = ? ORDER BY name', [$me['inst_id'], $role]);
    $rows = ints($rows, ['id', 'halaqa_id', 'active', 'last_seen']);
    if ($role === 'student') foreach ($rows as &$x) $x['stats'] = student_stats($x['id']);
    unset($x);
    if ($role === 'parent') foreach ($rows as &$x) $x['children'] = array_column(all('SELECT u.name FROM parent_links l JOIN users u ON u.id = l.student_id WHERE l.parent_id = ?', [$x['id']]), 'name');
    out(['ok' => true, 'users' => $rows]);
}
case 'inst.user.add': {
    $me = role('admin', 'teacher');
    $role = (string) arg('role', 'student');
    if (!in_array($role, $me['role'] === 'admin' ? ['student', 'teacher', 'parent', 'admin'] : ['student', 'parent'], true)) fail('لا يمكنك إضافة هذا النوع');
    $hid = arg('halaqa_id') ? (int) arg('halaqa_id') : null;
    if ($hid) check_halaqa($me, $hid);
    if ($role === 'student') {
        $st = inst_status((int) $me['inst_id']);
        if (!$st['active']) fail('اشتراك المؤسسة غير فعّال: ' . $st['reason'] . '. جدّده من «الاشتراك».', 402);
        if ($st['students'] >= $st['seats']) fail("بلغت المؤسسة حدها من الطلاب ({$st['seats']}). رقِّ الباقة لإضافة المزيد.", 402);
        if ($me['role'] === 'teacher' && !$hid) fail('اختر الحلقة');
    }
    if ($role === 'parent' && $me['role'] === 'teacher') { if (!(int) arg('student_id', 0)) fail('اختر الابن'); can_see_student($me, (int) arg('student_id')); }
    $u = new_user((int) $me['inst_id'], $role, need('name'), trim((string) arg('phone', '')), trim((string) arg('pass', '')), $role === 'student' ? $hid : null);
    if ($role === 'parent' && ($sid = (int) arg('student_id', 0))) { can_see_student($me, $sid); ins('parent_links', ['parent_id' => $u['id'], 'student_id' => $sid]); }
    out(['ok' => true] + $u);
}
case 'inst.user.update': {
    $me = role('admin', 'teacher'); $id = (int) arg('id');
    $u = one('SELECT * FROM users WHERE id = ? AND inst_id = ?', [$id, $me['inst_id']]);
    if (!$u) fail('المستخدم غير موجود', 404);
    if ($me['role'] === 'teacher') {
        if ($u['role'] === 'student') can_see_student($me, $id);
        elseif ($u['role'] === 'parent') {
            $ids = my_halaqa_ids($me) ?: [0];
            if (!val('SELECT 1 FROM parent_links l JOIN users s ON s.id = l.student_id WHERE l.parent_id = ? AND s.halaqa_id IN (' . implode(',', $ids) . ')', [$id])) fail('ولي الأمر هذا ليس لطالب في حلقاتك', 403);
        } else fail('ليست لديك صلاحية', 403);
    }
    if ($u['role'] === 'admin' && (int) $u['id'] === (int) $me['id'] && (int) arg('active', 1) === 0) fail('لا يمكنك إيقاف حسابك');
    $row = [];
    if (($n = trim((string) arg('name', ''))) !== '') $row['name'] = $n;
    if (arg('active') !== null) $row['active'] = (int) arg('active');
    // إعادة تفعيل طالب موقوف تأخذ مقعدًا، فلا بد من اشتراك فعّال ومقعد فارغ
    if ($u['role'] === 'student' && !(int) $u['active'] && !empty($row['active'])) {
        $st = inst_status((int) $me['inst_id']);
        if (!$st['active']) fail('اشتراك المؤسسة غير فعّال: ' . $st['reason'] . '. جدّده من «الاشتراك».', 402);
        if ($st['students'] >= $st['seats']) fail("بلغت المؤسسة حدها من الطلاب ({$st['seats']}). أوقف طالبًا آخر أو رقِّ الباقة.", 402);
    }
    if (arg('halaqa_id') !== null) { $h = (int) arg('halaqa_id'); if ($h) check_halaqa($me, $h); $row['halaqa_id'] = $h ?: null; }
    $newpass = null;
    if (arg('reset_pass')) { $newpass = (string) random_int(100000, 999999); $row['pass'] = password_hash($newpass, PASSWORD_DEFAULT); q('DELETE FROM tokens WHERE user_id = ?', [$id]); }
    upd('users', $row, 'id = ?', [$id]);
    if (isset($row['active']) && !$row['active']) q('DELETE FROM tokens WHERE user_id = ?', [$id]);
    out(['ok' => true, 'pass' => $newpass, 'login' => $u['phone']]);
}
case 'inst.parent.link': {
    $me = role('admin', 'teacher');
    $p = one("SELECT * FROM users WHERE id = ? AND role = 'parent' AND inst_id = ?", [(int) arg('parent_id'), $me['inst_id']]); if (!$p) fail('ولي الأمر غير موجود');
    $sid = (int) arg('student_id'); can_see_student($me, $sid);
    if (!val('SELECT 1 FROM parent_links WHERE parent_id = ? AND student_id = ?', [$p['id'], $sid])) ins('parent_links', ['parent_id' => $p['id'], 'student_id' => $sid]);
    out(['ok' => true]);
}
case 'inst.halaqat': {
    $me = role('admin', 'teacher');
    $ids = my_halaqa_ids($me) ?: [0];
    $rows = all('SELECT h.*, u.name teacher, (SELECT COUNT(*) FROM users s WHERE s.halaqa_id = h.id AND s.role = \'student\' AND s.active = 1) students FROM halaqat h LEFT JOIN users u ON u.id = h.teacher_id WHERE h.id IN (' . implode(',', $ids) . ') ORDER BY h.name');
    out(['ok' => true, 'halaqat' => ints($rows, ['id', 'inst_id', 'teacher_id', 'students', 'created'])]);
}
case 'inst.halaqa.save': {
    $me = role('admin');
    $tid = arg('teacher_id') ? (int) arg('teacher_id') : null;
    if ($tid && !val("SELECT 1 FROM users WHERE id = ? AND inst_id = ? AND role = 'teacher'", [$tid, $me['inst_id']])) fail('المحفّظ غير موجود');
    $row = ['name' => need('name'), 'teacher_id' => $tid, 'riwaya' => (string) arg('riwaya', 'hafs'), 'schedule' => (string) arg('schedule', '')];
    if ($id = (int) arg('id', 0)) { check_halaqa($me, $id); upd('halaqat', $row, 'id = ?', [$id]); }
    else $id = ins('halaqat', $row + ['inst_id' => $me['inst_id'], 'created' => now()]);
    if ($tid) notify($tid, "أُسندت إليك حلقة «{$row['name']}»");
    out(['ok' => true, 'id' => $id]);
}
case 'inst.halaqa.delete': {
    $me = role('admin'); $id = (int) arg('id'); check_halaqa($me, $id);
    q('UPDATE users SET halaqa_id = NULL WHERE halaqa_id = ?', [$id]); q('DELETE FROM halaqat WHERE id = ?', [$id]);
    out(['ok' => true]);
}
case 'inst.code.redeem': {
    $me = role('admin');
    $code = strtoupper(preg_replace('/\s+/', '', need('code')));
    db()->beginTransaction();
    $c = one('SELECT * FROM codes WHERE code = ?', [$code]);
    if (!$c) { db()->rollBack(); fail('الكود غير صحيح. تأكد من كتابته.'); }
    if ($c['used_inst']) { db()->rollBack(); fail('هذا الكود استُعمل من قبل'); }
    // تحديث مشروط: لو استُعمل الكود نفسه من مؤسستين في نفس اللحظة تنجح واحدة فقط
    if (q('UPDATE codes SET used_inst = ?, used_at = ? WHERE code = ? AND used_inst IS NULL', [$me['inst_id'], now(), $code])->rowCount() !== 1) { db()->rollBack(); fail('هذا الكود استُعمل من قبل'); }
    $plan = $c['plan_id'] ? (string) val('SELECT name FROM plans WHERE id = ?', [$c['plan_id']]) : '';
    extend_inst((int) $me['inst_id'], (int) $c['months'], (int) $c['seats'], $plan ?: "{$c['seats']} طالب");
    db()->commit();
    out(['ok' => true, 'status' => inst_status((int) $me['inst_id'])]);
}
case 'inst.pay.start': {
    $me = role('admin');
    if (!paymob_ready()) fail('الدفع الإلكتروني غير مفعّل بعد. استعمل كود التفعيل.');
    $plan = one('SELECT * FROM plans WHERE id = ? AND active = 1', [(int) arg('plan_id')]); if (!$plan) fail('اختر باقة');
    $inst = one('SELECT * FROM institutions WHERE id = ?', [$me['inst_id']]);
    $ref = 'TL' . $inst['id'] . '-' . now() . '-' . rand_code(5);
    ins('payments', ['inst_id' => $inst['id'], 'plan_id' => $plan['id'], 'amount' => (int) $plan['price'], 'ref' => $ref, 'created' => now()]);
    $p = paymob_intention($inst, $plan, $me, $ref);
    out(['ok' => true, 'url' => $p['url'], 'ref' => $ref]);
}
case 'inst.payments': { $me = role('admin'); out(['ok' => true, 'payments' => ints(all('SELECT p.ref, p.amount, p.status, p.created, p.paid_at, pl.name plan FROM payments p LEFT JOIN plans pl ON pl.id = p.plan_id WHERE p.inst_id = ? ORDER BY p.id DESC', [$me['inst_id']]), ['amount', 'created', 'paid_at'])]); }

/* ================================================================ المحفّظ: الأوراد والجلسات والحضور والشهادات */
case 'teach.assign': {
    $me = role('admin', 'teacher');
    $hid = arg('halaqa_id') ? (int) arg('halaqa_id') : null; $sid = arg('student_id') ? (int) arg('student_id') : null;
    if (!$hid && !$sid) fail('اختر الحلقة أو الطالب');
    if ($hid) check_halaqa($me, $hid);
    if ($sid) { $st = can_see_student($me, $sid); $hid = $hid ?: ($st['halaqa_id'] ? (int) $st['halaqa_id'] : null); }
    $s = (int) arg('s'); $a1 = (int) arg('a1'); $a2 = (int) arg('a2', $a1);
    if ($s < 1 || $s > 114 || $a1 < 1 || $a2 < $a1) fail('حدّد السورة والآيات');
    $id = ins('assignments', ['inst_id' => $me['inst_id'], 'halaqa_id' => $sid ? null : $hid, 'student_id' => $sid, 'teacher_id' => $me['id'], 'kind' => (string) arg('kind', 'حفظ'),
        'riwaya' => (string) arg('riwaya', 'hafs'), 's' => $s, 'a1' => $a1, 'a2' => $a2, 'due' => (int) arg('due', 0), 'pass_pct' => (int) arg('pass_pct', 90), 'note' => (string) arg('note', ''), 'created' => now()]);
    $targets = $sid ? [$sid] : array_map('intval', array_column(all("SELECT id FROM users WHERE halaqa_id = ? AND role = 'student' AND active = 1", [$hid]), 'id'));
    foreach ($targets as $t) notify($t, 'ورد جديد: ' . arg('kind', 'حفظ') . ' ' . sname($s) . " من $a1 إلى $a2");
    out(['ok' => true, 'id' => $id, 'students' => count($targets)]);
}
case 'teach.assignments': {
    $me = role('admin', 'teacher');
    $ids = my_halaqa_ids($me) ?: [0];
    $rows = all('SELECT a.*, h.name halaqa, u.name student, (SELECT COUNT(*) FROM assignment_done d WHERE d.assignment_id = a.id) done
        FROM assignments a LEFT JOIN halaqat h ON h.id = a.halaqa_id LEFT JOIN users u ON u.id = a.student_id
        WHERE a.inst_id = ? AND (a.halaqa_id IN (' . implode(',', $ids) . ') OR a.teacher_id = ?' . ($me['role'] === 'admin' ? ' OR 1 = 1' : '') . ') ORDER BY a.id DESC LIMIT 200', [$me['inst_id'], $me['id']]);
    foreach ($rows as &$x) $x['surah'] = sname((int) $x['s']);
    out(['ok' => true, 'assignments' => ints($rows, ['id', 'halaqa_id', 'student_id', 's', 'a1', 'a2', 'due', 'pass_pct', 'created', 'done'])]);
}
case 'teach.assign.delete': {
    $me = role('admin', 'teacher');
    q('DELETE FROM assignments WHERE id = ? AND inst_id = ?' . ($me['role'] === 'teacher' ? ' AND teacher_id = ' . (int) $me['id'] : ''), [(int) arg('id'), $me['inst_id']]);
    out(['ok' => true]);
}
case 'teach.student': {
    $me = role('admin', 'teacher', 'parent', 'owner');
    $s = can_see_student($me, (int) arg('id'));
    $sess = all('SELECT id, t, riwaya, s, a1, a2, mode, pct, grade, errs, words, dur, note, assignment_id FROM sessions WHERE student_id = ? ORDER BY t DESC LIMIT 100', [$s['id']]);
    foreach ($sess as &$x) $x['surah'] = sname((int) $x['s']);
    $att = all('SELECT day, status FROM attendance WHERE student_id = ? ORDER BY day DESC LIMIT 60', [$s['id']]);
    $certs = all('SELECT code, title, created FROM certificates WHERE student_id = ? ORDER BY id DESC', [$s['id']]);
    $parents = all('SELECT u.id, u.name, u.phone FROM parent_links l JOIN users u ON u.id = l.parent_id WHERE l.student_id = ?', [$s['id']]);
    out(['ok' => true, 'student' => public_user($s) + ['stats' => student_stats((int) $s['id'])], 'sessions' => ints($sess, ['id', 't', 's', 'a1', 'a2', 'pct', 'errs', 'words', 'dur', 'assignment_id']),
        'attendance' => $att, 'certificates' => $certs, 'parents' => $me['role'] === 'parent' ? [] : ints($parents, ['id']), 'report' => report_text($s)]);
}
case 'teach.session': {
    $me = role('admin', 'teacher', 'parent', 'student', 'owner');
    $x = one('SELECT * FROM sessions WHERE id = ?', [(int) arg('id')]); if (!$x) fail('الجلسة غير موجودة', 404);
    can_see_student($me, (int) $x['student_id']);
    $x['log'] = json_decode($x['log'] ?: '[]', true); $x['surah'] = sname((int) $x['s']);
    out(['ok' => true, 'session' => $x]);
}
case 'teach.note': {
    $me = role('admin', 'teacher');
    $x = one('SELECT * FROM sessions WHERE id = ?', [(int) arg('id')]); if (!$x) fail('الجلسة غير موجودة', 404);
    can_see_student($me, (int) $x['student_id']);
    upd('sessions', ['note' => (string) arg('note', '')], 'id = ?', [$x['id']]);
    notify((int) $x['student_id'], 'كتب محفّظك ملاحظة على تسميع ' . sname((int) $x['s']) . ': ' . arg('note', ''));
    out(['ok' => true]);
}
case 'teach.attendance': {
    $me = role('admin', 'teacher');
    $hid = (int) arg('halaqa_id'); check_halaqa($me, $hid);
    $day = preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) arg('day', '')) ? (string) arg('day') : date('Y-m-d');
    $marks = arg('marks');
    if (is_array($marks)) foreach ($marks as $sid => $st) {
        if (!in_array($st, ['حاضر', 'غائب', 'متأخر', 'معذور'], true)) continue;
        if (!val('SELECT 1 FROM users WHERE id = ? AND halaqa_id = ?', [(int) $sid, $hid])) continue;
        q('DELETE FROM attendance WHERE halaqa_id = ? AND student_id = ? AND day = ?', [$hid, (int) $sid, $day]);
        ins('attendance', ['halaqa_id' => $hid, 'student_id' => (int) $sid, 'day' => $day, 'status' => $st]);
        if ($st === 'غائب') foreach (all('SELECT parent_id FROM parent_links WHERE student_id = ?', [(int) $sid]) as $p)
            notify((int) $p['parent_id'], 'غاب ابنكم عن الحلقة يوم ' . $day);
    }
    $rows = all("SELECT u.id, u.name, a.status FROM users u LEFT JOIN attendance a ON a.student_id = u.id AND a.halaqa_id = ? AND a.day = ? WHERE u.halaqa_id = ? AND u.role = 'student' AND u.active = 1 ORDER BY u.name", [$hid, $day, $hid]);
    out(['ok' => true, 'day' => $day, 'students' => ints($rows, ['id'])]);
}
case 'teach.cert': {
    $me = role('admin', 'teacher');
    $s = can_see_student($me, (int) arg('student_id'));
    do { $code = rand_code(8); } while (val('SELECT 1 FROM certificates WHERE code = ?', [$code]));
    ins('certificates', ['code' => $code, 'student_id' => $s['id'], 'inst_id' => $s['inst_id'], 'title' => need('title'), 'detail' => (string) arg('detail', ''), 'issued_by' => $me['id'], 'created' => now()]);
    notify((int) $s['id'], 'مبارك! صدرت لك شهادة: ' . arg('title'));
    foreach (all('SELECT parent_id FROM parent_links WHERE student_id = ?', [$s['id']]) as $p) notify((int) $p['parent_id'], "صدرت لابنكم {$s['name']} شهادة: " . arg('title'));
    out(['ok' => true, 'code' => $code, 'verify' => base_url() . '/panel/#verify/' . $code]);
}
case 'teach.board': {
    $me = me(); $hid = (int) arg('halaqa_id', $me['halaqa_id'] ?? 0);
    if ($me['role'] !== 'student') check_halaqa($me, $hid); elseif ($hid !== (int) $me['halaqa_id']) fail('ليست حلقتك', 403);
    $rows = all("SELECT u.id, u.name, COUNT(s.id) n, COALESCE(SUM(s.words * s.pct) / 100, 0) pts, ROUND(AVG(s.pct)) avg
        FROM users u LEFT JOIN sessions s ON s.student_id = u.id AND s.t > ? WHERE u.halaqa_id = ? AND u.role = 'student' AND u.active = 1
        GROUP BY u.id, u.name ORDER BY pts DESC", [now() - 7 * DAY, $hid]);
    out(['ok' => true, 'board' => ints($rows, ['id', 'n', 'pts', 'avg'])]);
}

/* ================================================================ الطالب: رفع الجلسات والأوراد */
case 'stu.sync': {
    $me = role('student');
    $st = inst_status((int) $me['inst_id']);
    $saved = 0; $done = [];
    if ($st['active']) foreach ((array) arg('sessions', []) as $x) {
        if (!is_array($x) || empty($x['cid'])) continue;
        $cid = substr((string) $x['cid'], 0, 40);
        if (val('SELECT 1 FROM sessions WHERE student_id = ? AND client_id = ?', [$me['id'], $cid])) { $saved++; continue; }
        $aid = !empty($x['assignment_id']) ? (int) $x['assignment_id'] : null;
        // الورد لازم يكون لهذا الطالب: له وحده، أو لحلقته في مؤسسته
        $a = $aid ? one('SELECT * FROM assignments WHERE id = ? AND inst_id = ? AND (student_id = ? OR (student_id IS NULL AND halaqa_id = ?))', [$aid, $me['inst_id'], $me['id'], (int) ($me['halaqa_id'] ?? 0)]) : null;
        if (!$a) $aid = null;
        $log = json_encode(array_slice((array) ($x['log'] ?? []), 0, 300), JSON_UNESCAPED_UNICODE);
        ins('sessions', ['student_id' => $me['id'], 'inst_id' => $me['inst_id'], 't' => intdiv((int) ($x['t'] ?? now() * 1000), 1000), 'riwaya' => substr((string) ($x['r'] ?? 'hafs'), 0, 12),
            's' => (int) ($x['s'] ?? 0), 'a1' => (int) ($x['a1'] ?? 0), 'a2' => (int) ($x['a2'] ?? 0), 'mode' => substr((string) ($x['mode'] ?? ''), 0, 12), 'pct' => max(0, min(100, (int) ($x['pct'] ?? 0))),
            'grade' => substr((string) ($x['grade'] ?? ''), 0, 30), 'errs' => (int) ($x['errs'] ?? 0), 'words' => (int) ($x['words'] ?? 0), 'dur' => (int) ($x['dur'] ?? 0),
            'log' => $log, 'assignment_id' => $aid, 'client_id' => $cid, 'created' => now()]);
        $saved++;
        // يُحسب الورد منجزًا إذا سمّعه كله من أوله إلى آخره (وفي غير حفص يكفي بلوغ آخر السورة في روايته لاختلاف عدّ الآي) بالرواية المطلوبة وبالنسبة المطلوبة
        $xa1 = (int) ($x['a1'] ?? 0); $xa2 = (int) ($x['a2'] ?? 0);
        $covers = $a && $xa1 >= 1 && $xa1 <= (int) $a['a1'] && ($xa2 >= (int) $a['a2'] || (($a['riwaya'] ?: 'hafs') !== 'hafs' && !empty($x['full']) && $xa2 >= (int) $a['a1']));
        if ($a && $covers && (int) $a['s'] === (int) ($x['s'] ?? 0) && (string) ($x['r'] ?? 'hafs') === (string) ($a['riwaya'] ?: 'hafs') && (int) ($x['pct'] ?? 0) >= (int) $a['pass_pct'] && !val('SELECT 1 FROM assignment_done WHERE assignment_id = ? AND student_id = ?', [$aid, $me['id']])) {
            ins('assignment_done', ['assignment_id' => $aid, 'student_id' => $me['id'], 'pct' => (int) $x['pct'], 't' => now()]);
            $done[] = $aid;
            notify((int) $a['teacher_id'], "أنجز {$me['name']} ورد " . sname((int) $a['s']) . " {$a['a1']}–{$a['a2']} بنسبة {$x['pct']}٪");
            foreach (all('SELECT parent_id FROM parent_links WHERE student_id = ?', [$me['id']]) as $p) notify((int) $p['parent_id'], "أنجز {$me['name']} ورده: " . sname((int) $a['s']) . " بنسبة {$x['pct']}٪");
        }
    }
    if ($st['active'] && !is_imp()) plans_tick_student((int) $me['id']);
    $as = all('SELECT a.id, a.kind, a.riwaya, a.s, a.a1, a.a2, a.due, a.pass_pct, a.note, u.name teacher,
        (SELECT d.pct FROM assignment_done d WHERE d.assignment_id = a.id AND d.student_id = ?) done
        FROM assignments a LEFT JOIN users u ON u.id = a.teacher_id WHERE (a.student_id = ? OR a.halaqa_id = ?) AND a.created > ? ORDER BY a.id DESC LIMIT 40',
        [$me['id'], $me['id'], $me['halaqa_id'] ?? 0, now() - 60 * DAY]);
    foreach ($as as &$a) $a['surah'] = sname((int) $a['s']);
    $notices = all('SELECT id, text, created FROM notices WHERE user_id = ? AND seen = 0 ORDER BY id', [$me['id']]);
    if (!is_imp()) q('UPDATE notices SET seen = 1 WHERE user_id = ?', [$me['id']]);
    $rank = null;
    if ($me['halaqa_id']) foreach (halaqat_challenge((int) $me['inst_id'])['halaqat'] as $h) if ($h['id'] === (int) $me['halaqa_id']) $rank = ['rank' => $h['rank'], 'of' => (int) val('SELECT COUNT(*) FROM halaqat WHERE inst_id = ?', [$me['inst_id']]), 'name' => $h['name']];
    out(['ok' => true, 'saved' => $saved, 'done' => $done, 'active' => $st['active'], 'reason' => $st['reason'], 'badges' => array_values(array_filter(student_badges((int) $me['id']), fn($b) => $b['got'])), 'halaqa_rank' => $rank,
        'assignments' => ints($as, ['id', 's', 'a1', 'a2', 'due', 'pass_pct']), 'notices' => ints($notices, ['id', 'created'])]);
}

/* ================================================================ ولي الأمر */
case 'parent.children': {
    $me = role('parent');
    $rows = all('SELECT u.id, u.name, u.halaqa_id, h.name halaqa FROM parent_links l JOIN users u ON u.id = l.student_id LEFT JOIN halaqat h ON h.id = u.halaqa_id WHERE l.parent_id = ?', [$me['id']]);
    $rows = ints($rows, ['id', 'halaqa_id']);
    foreach ($rows as &$x) $x['stats'] = student_stats($x['id']);
    out(['ok' => true, 'children' => $rows]);
}

/* ================================================================ Paymob: الإشعار والإرجاع */
case 'pay.webhook': {
    $in = input(); $obj = $in['obj'] ?? null;
    if (($in['type'] ?? '') !== 'TRANSACTION' || !is_array($obj)) out(['ok' => true, 'ignored' => true]);
    if (!paymob_hmac_ok($obj, (string) ($_GET['hmac'] ?? ''))) fail('bad hmac', 401);
    $ref = (string) ($obj['order']['merchant_order_id'] ?? '');
    settle_payment($ref, (string) $obj['id'], !empty($obj['success']) && empty($obj['pending']) && empty($obj['is_voided']) && empty($obj['is_refunded']));
    out(['ok' => true]);
}
case 'pay.return': {
    $g = $_GET; $obj = paymob_flat_to_obj($g); $ok = false;
    if (paymob_hmac_ok($obj, (string) ($g['hmac'] ?? ''))) {
        $p = settle_payment((string) ($g['merchant_order_id'] ?? ''), (string) ($g['id'] ?? ''), ($g['success'] ?? '') === 'true' && ($g['pending'] ?? '') !== 'true');
        $ok = $p && $p['status'] === 'paid';
    }
    header('Location: panel/#paid/' . ($ok ? 'ok' : 'fail'));
    exit;
}

/* ================================================================ 2.2.0: خطة الحفظ */
case 'teach.plans': {
    $me = role('admin', 'teacher');
    $sid = (int) arg('student_id', 0);
    $ids = $sid ? [can_see_student($me, $sid)['id']] : my_student_ids($me);
    $rows = $ids ? all('SELECT p.*, u.name student FROM memo_plans p JOIN users u ON u.id = p.student_id WHERE p.student_id IN (' . implode(',', array_map('intval', $ids)) . ') AND p.active < 3 ORDER BY p.active, u.name') : [];
    out(['ok' => true, 'plans' => array_map('plan_row', $rows)]);
}
case 'teach.plan.save': {
    $me = role('admin', 'teacher');
    $hid = (int) arg('halaqa_id', 0); $sid = (int) arg('student_id', 0);
    if ($hid) { check_halaqa($me, $hid); $targets = array_map('intval', array_column(all("SELECT id FROM users WHERE halaqa_id = ? AND role = 'student' AND active = 1", [$hid]), 'id')); }
    elseif ($sid) { can_see_student($me, $sid); $targets = [$sid]; }
    else fail('اختر الحلقة أو الطالب');
    if (!$targets) fail('لا طلاب في هذه الحلقة');
    $s1 = (int) arg('s1'); $a1 = (int) arg('a1', 1); $s2 = (int) arg('s2', $s1); $a2 = (int) arg('a2', 0);
    $c = mushaf()['counts'];
    if ($s1 < 1 || $s1 > 114 || $s2 < 1 || $s2 > 114) fail('حدّد السورة');
    if ($a2 < 1) $a2 = $c[$s2];
    if ($a1 < 1 || $a1 > $c[$s1] || $a2 > $c[$s2]) fail('رقم الآية أكبر من عدد آيات السورة');
    $from = gidx($s1, $a1); $to = gidx($s2, $a2);
    if ($to < $from) fail('نهاية الخطة قبل بدايتها');
    $per = max(1, min(300, (int) arg('per_day', 5)));
    $days = array_values(array_unique(array_filter(array_map('intval', (array) arg('days', [0, 1, 2, 3, 4, 6])), fn($d) => $d >= 0 && $d <= 6)));
    if (!$days) fail('اختر أيام الخطة');
    sort($days);
    $made = 0; $dup = [];
    foreach ($targets as $t) {
        // خطة فعّالة تتداخل مع نفس الآيات لنفس الطالب: لا نكررها
        if (val('SELECT 1 FROM memo_plans WHERE student_id = ? AND active IN (0, 1) AND from_g <= ? AND to_g >= ?', [$t, $to, $from])) { $dup[] = (string) val('SELECT name FROM users WHERE id = ?', [$t]); continue; }
        $pid = ins('memo_plans', ['inst_id' => $me['inst_id'], 'teacher_id' => $me['id'], 'student_id' => $t, 'name' => mb_substr(trim((string) arg('name', '')), 0, 190), 'kind' => (string) arg('kind', 'حفظ'),
            'riwaya' => (string) arg('riwaya', 'hafs'), 'from_g' => $from, 'to_g' => $to, 'cur_g' => $from, 'per_day' => $per, 'days' => implode(',', $days), 'pass_pct' => max(50, min(100, (int) arg('pass_pct', 90))), 'active' => 1, 'created' => now()]);
        notify($t, 'وضع لك محفّظك خطة حفظ: ' . plan_text($from, $to) . " — $per آيات في اليوم");
        plan_tick(one('SELECT * FROM memo_plans WHERE id = ?', [$pid]));
        $made++;
    }
    if (!$made && $dup) fail('عنده خطة فعّالة لنفس الآيات: ' . implode('، ', $dup));
    out(['ok' => true, 'students' => $made, 'skipped' => $dup]);
}
case 'teach.plan.update': {
    $me = role('admin', 'teacher');
    $p = one('SELECT * FROM memo_plans WHERE id = ? AND inst_id = ?', [(int) arg('id'), $me['inst_id']]); if (!$p) fail('الخطة غير موجودة', 404);
    can_see_student($me, (int) $p['student_id']);
    if (arg('delete')) { q('DELETE FROM memo_plans WHERE id = ?', [$p['id']]); out(['ok' => true]); }
    $row = [];
    if (arg('active') !== null && (int) $p['active'] !== 2) $row['active'] = (int) arg('active') ? 1 : 0;
    if (arg('per_day') !== null) $row['per_day'] = max(1, min(300, (int) arg('per_day')));
    upd('memo_plans', $row, 'id = ?', [$p['id']]);
    out(['ok' => true]);
}

/* ================================================================ 2.2.0: خريطة المصحف والأوسمة والأخطاء المتكررة */
case 'teach.map': { $me = me(); $s = can_see_student($me, (int) arg('id', $me['id'])); out(['ok' => true, 'map' => student_map((int) $s['id']), 'badges' => student_badges((int) $s['id'])]); }
case 'teach.mistakes': {
    $me = role('admin', 'teacher');
    $days = max(1, min(365, (int) arg('days', 30)));
    if ($hid = (int) arg('halaqa_id', 0)) { check_halaqa($me, $hid); $ids = array_map('intval', array_column(all("SELECT id FROM users WHERE halaqa_id = ? AND role = 'student'", [$hid]), 'id')); }
    else $ids = my_student_ids($me);
    out(['ok' => true, 'days' => $days, 'students' => count($ids), 'items' => mistakes_of($ids, now() - $days * DAY)]);
}
case 'inst.challenge': {
    $me = me();
    if (!in_array($me['role'], ['admin', 'teacher', 'student'], true) || !$me['inst_id']) fail('ليست لديك صلاحية لهذا', 403);
    out(['ok' => true] + halaqat_challenge((int) $me['inst_id']));
}

/* ================================================================ 2.2.0: المتابعة (من تأخر عن التسميع أو قرب موعد ورده) */
case 'teach.followup': {
    $me = role('admin', 'teacher');
    $idle = max(1, min(60, (int) arg('idle', 3)));
    $ids = my_student_ids($me); $out = [];
    foreach ($ids ? all('SELECT u.id, u.name, u.halaqa_id, h.name halaqa, (SELECT MAX(t) FROM sessions s WHERE s.student_id = u.id) last FROM users u LEFT JOIN halaqat h ON h.id = u.halaqa_id WHERE u.id IN (' . implode(',', $ids) . ') ORDER BY u.name') : [] as $u) {
        $why = [];
        $last = (int) $u['last']; $d = $last ? (int) floor((now() - $last) / DAY) : -1;
        if ($d < 0) $why[] = ['idle', 'لم يسمّع في تالين بعد'];
        elseif ($d >= $idle) $why[] = ['idle', "لم يسمّع منذ $d " . ($d > 10 ? 'يومًا' : 'أيام')];
        foreach (all('SELECT a.s, a.a1, a.a2, a.due, a.kind FROM assignments a WHERE (a.student_id = ? OR (a.student_id IS NULL AND a.halaqa_id = ?)) AND a.due > 0 AND a.due < ? AND a.due > ?
            AND NOT EXISTS (SELECT 1 FROM assignment_done x WHERE x.assignment_id = a.id AND x.student_id = ?) ORDER BY a.due LIMIT 3', [$u['id'], (int) $u['halaqa_id'], now() + DAY, now() - 7 * DAY, $u['id']]) as $a)
            $why[] = [(int) $a['due'] < now() ? 'late' : 'soon', ((int) $a['due'] < now() ? 'فات موعد ورد ' : 'يحين موعد ورد ') . $a['kind'] . ': ' . sname((int) $a['s']) . " {$a['a1']}–{$a['a2']}"];
        if (!$why) continue;
        $out[] = ['id' => (int) $u['id'], 'name' => $u['name'], 'halaqa' => $u['halaqa'], 'days' => $d, 'why' => $why,
            'parents' => all('SELECT p.name, p.phone FROM parent_links l JOIN users p ON p.id = l.parent_id WHERE l.student_id = ? AND p.active = 1', [$u['id']])];
    }
    out(['ok' => true, 'idle' => $idle, 'students' => $out, 'inst' => (string) val('SELECT name FROM institutions WHERE id = ?', [$me['inst_id']])]);
}

/* ================================================================ 2.2.0: التقرير الشهري */
case 'teach.monthly': {
    $me = me(); $s = can_see_student($me, (int) arg('id', $me['id'])); $sid = (int) $s['id'];
    [$m, $from, $to] = month_range((string) arg('month', ''));
    $sess = all('SELECT t, s, a1, a2, pct, words, dur, errs, note FROM sessions WHERE student_id = ? AND t >= ? AND t < ? ORDER BY t', [$sid, $from, $to]);
    $weeks = [];
    foreach ($sess as $x) { $w = (int) floor(((int) date('j', (int) $x['t']) - 1) / 7) + 1; $weeks[$w] ??= ['n' => 0, 'sum' => 0, 'words' => 0]; $weeks[$w]['n']++; $weeks[$w]['sum'] += (int) $x['pct']; $weeks[$w]['words'] += (int) $x['words']; }
    $wk = []; $nw = (int) ceil((int) date('t', $from) / 7);
    for ($w = 1; $w <= $nw; $w++) $wk[] = ['week' => $w, 'n' => $weeks[$w]['n'] ?? 0, 'avg' => isset($weeks[$w]) ? (int) round($weeks[$w]['sum'] / $weeks[$w]['n']) : 0, 'words' => $weeks[$w]['words'] ?? 0];
    $sur = [];
    foreach ($sess as $x) { $k = (int) $x['s']; $sur[$k] ??= ['s' => $k, 'surah' => sname($k), 'a1' => 999, 'a2' => 0, 'best' => 0, 'n' => 0]; $sur[$k]['a1'] = min($sur[$k]['a1'], (int) $x['a1']); $sur[$k]['a2'] = max($sur[$k]['a2'], (int) $x['a2']); $sur[$k]['best'] = max($sur[$k]['best'], (int) $x['pct']); $sur[$k]['n']++; }
    $asg = all('SELECT a.id, a.kind, a.s, a.a1, a.a2, (SELECT d.pct FROM assignment_done d WHERE d.assignment_id = a.id AND d.student_id = ?) done FROM assignments a WHERE (a.student_id = ? OR (a.student_id IS NULL AND a.halaqa_id = ?)) AND a.created >= ? AND a.created < ?', [$sid, $sid, (int) $s['halaqa_id'], $from, $to]);
    $att = []; foreach (all('SELECT status, COUNT(*) n FROM attendance WHERE student_id = ? AND day >= ? AND day < ? GROUP BY status', [$sid, date('Y-m-d', $from), date('Y-m-d', $to)]) as $a) $att[$a['status']] = (int) $a['n'];
    $map = student_map($sid);
    out(['ok' => true, 'month' => $m, 'student' => ['id' => $sid, 'name' => $s['name']],
        'inst' => (string) val('SELECT name FROM institutions WHERE id = ?', [$s['inst_id']]), 'halaqa' => one('SELECT h.name, u.name teacher FROM halaqat h LEFT JOIN users u ON u.id = h.teacher_id WHERE h.id = ?', [(int) $s['halaqa_id']]),
        'sessions' => count($sess), 'avg' => $sess ? (int) round(array_sum(array_column($sess, 'pct')) / count($sess)) : 0, 'words' => array_sum(array_column($sess, 'words')),
        'minutes' => (int) round(array_sum(array_column($sess, 'dur')) / 60), 'days' => count(array_unique(array_map(fn($x) => date('Y-m-d', (int) $x['t']), $sess))),
        'weeks' => $wk, 'surahs' => array_values($sur), 'assigned' => count($asg), 'assigned_done' => count(array_filter($asg, fn($a) => $a['done'] !== null)), 'attendance' => $att,
        'mistakes' => array_slice(mistakes_of([$sid], $from, $to), 0, 8), 'notes' => array_values(array_filter(array_map(fn($x) => $x['note'] ? ['t' => (int) $x['t'], 'note' => $x['note']] : null, $sess))),
        'map' => ['pct' => $map['pct'], 'memorized' => $map['memorized'], 'total' => $map['total']],
        'badges' => array_values(array_filter(student_badges($sid), fn($b) => $b['got'])),
        'certificates' => all('SELECT code, title, created FROM certificates WHERE student_id = ? AND created >= ? AND created < ?', [$sid, $from, $to])]);
}
case 'inst.monthly': {
    $me = role('admin');
    [$m, $from, $to] = month_range((string) arg('month', ''));
    $rows = [];
    foreach (all('SELECT h.id, h.name, u.name teacher FROM halaqat h LEFT JOIN users u ON u.id = h.teacher_id WHERE h.inst_id = ? ORDER BY h.name', [$me['inst_id']]) as $h) {
        $st = (int) val("SELECT COUNT(*) FROM users WHERE halaqa_id = ? AND role = 'student' AND active = 1", [$h['id']]);
        $x = one("SELECT COUNT(*) n, AVG(s.pct) avg, COALESCE(SUM(s.words),0) w, COUNT(DISTINCT s.student_id) act FROM sessions s JOIN users u ON u.id = s.student_id WHERE u.halaqa_id = ? AND s.t >= ? AND s.t < ?", [$h['id'], $from, $to]);
        $as = (int) val('SELECT COUNT(*) FROM assignments a JOIN users u ON (u.id = a.student_id OR (a.student_id IS NULL AND u.halaqa_id = a.halaqa_id)) WHERE u.halaqa_id = ? AND u.role = \'student\' AND a.created >= ? AND a.created < ?', [$h['id'], $from, $to]);
        $dn = (int) val('SELECT COUNT(*) FROM assignment_done d JOIN assignments a ON a.id = d.assignment_id JOIN users u ON u.id = d.student_id WHERE u.halaqa_id = ? AND a.created >= ? AND a.created < ?', [$h['id'], $from, $to]);
        $at = one("SELECT COUNT(*) n, SUM(CASE WHEN status IN ('حاضر', 'متأخر') THEN 1 ELSE 0 END) p FROM attendance WHERE halaqa_id = ? AND day >= ? AND day < ?", [$h['id'], date('Y-m-d', $from), date('Y-m-d', $to)]);
        $rows[] = ['name' => $h['name'], 'teacher' => $h['teacher'], 'students' => $st, 'active' => (int) $x['act'], 'sessions' => (int) $x['n'], 'avg' => (int) round((float) $x['avg']), 'words' => (int) $x['w'],
            'assign_pct' => $as ? (int) round(100 * $dn / $as) : null, 'attend_pct' => (int) $at['n'] ? (int) round(100 * (int) $at['p'] / (int) $at['n']) : null];
    }
    out(['ok' => true, 'month' => $m, 'inst' => (string) val('SELECT name FROM institutions WHERE id = ?', [$me['inst_id']]), 'halaqat' => $rows]);
}

/* ================================================================ 2.2.0: استيراد الطلاب من Excel أو CSV */
case 'inst.import.preview': {
    $me = role('admin', 'teacher');
    $up = $_FILES['file'] ?? null;
    if (!$up || ($up['error'] ?? 1) !== UPLOAD_ERR_OK) fail('اختر ملف Excel أو CSV');
    if (!preg_match('/\.(xlsx|csv|txt)$/i', (string) $up['name'])) fail('الملف لازم يكون Excel (xlsx) أو CSV. لو الملف xls قديم احفظه من Excel بصيغة xlsx.');
    $rows = parse_students(read_sheet($up['tmp_name'], (string) $up['name']));
    if (!$rows) fail('لم أجد أسماء في الملف. أول عمود هو اسم الطالب.');
    foreach ($rows as &$x) {
        $x['problem'] = '';
        if ($x['phone'] !== '') { $l = login_norm($x['phone']); if (strlen($l) < 4) $x['problem'] = 'رقم الهاتف قصير'; elseif (val('SELECT 1 FROM users WHERE phone = ?', [$l])) $x['problem'] = 'رقم الطالب مسجّل من قبل'; }
    }
    unset($x);
    $st = inst_status((int) $me['inst_id']);
    out(['ok' => true, 'rows' => $rows, 'seats_left' => max(0, $st['seats'] - $st['students']), 'active' => $st['active'], 'reason' => $st['reason']]);
}
case 'inst.import.commit': {
    $me = role('admin', 'teacher');
    $hid = (int) arg('halaqa_id', 0);
    if ($hid) check_halaqa($me, $hid); elseif ($me['role'] === 'teacher') fail('اختر الحلقة');
    $rows = array_slice((array) arg('rows', []), 0, 500);
    $st = inst_status((int) $me['inst_id']);
    if (!$st['active']) fail('اشتراك المؤسسة غير فعّال: ' . $st['reason'], 402);
    if (count($rows) > $st['seats'] - $st['students']) fail('عدد الطلاب في الملف (' . count($rows) . ') أكبر من المقاعد الفارغة (' . max(0, $st['seats'] - $st['students']) . '). رقِّ الباقة أو قلّل الأسماء.', 402);
    $made = []; $skipped = [];
    db()->beginTransaction();
    foreach ($rows as $x) {
        $name = trim((string) ($x['name'] ?? '')); if ($name === '') continue;
        $ph = trim((string) ($x['phone'] ?? '')); $l = $ph !== '' ? login_norm($ph) : '';
        if ($l !== '' && (strlen($l) < 4 || val('SELECT 1 FROM users WHERE phone = ?', [$l]))) { $skipped[] = ['name' => $name, 'why' => 'رقم الهاتف مسجّل من قبل أو قصير']; continue; }
        $u = new_user((int) $me['inst_id'], 'student', mb_substr($name, 0, 190), $l, '', $hid ?: null);
        $item = ['name' => $name, 'login' => $u['login'], 'pass' => $u['pass'], 'role' => 'طالب'];
        $pp = trim((string) ($x['parent_phone'] ?? ''));
        if ($pp !== '') {
            $pl = login_norm($pp); $ex = strlen($pl) >= 4 ? one('SELECT * FROM users WHERE phone = ?', [$pl]) : null;
            if ($ex && $ex['role'] === 'parent' && (int) $ex['inst_id'] === (int) $me['inst_id']) { ins('parent_links', ['parent_id' => $ex['id'], 'student_id' => $u['id']]); $item['parent'] = ['name' => $ex['name'], 'login' => $ex['phone'], 'pass' => null]; }
            elseif (!$ex && strlen($pl) >= 4) { $pu = new_user((int) $me['inst_id'], 'parent', mb_substr(trim((string) ($x['parent'] ?? '')) ?: "ولي أمر $name", 0, 190), $pl, ''); ins('parent_links', ['parent_id' => $pu['id'], 'student_id' => $u['id']]); $item['parent'] = ['name' => trim((string) ($x['parent'] ?? '')) ?: "ولي أمر $name", 'login' => $pu['login'], 'pass' => $pu['pass']]; }
            else $skipped[] = ['name' => $name, 'why' => 'هاتف ولي الأمر مسجّل لحساب آخر، فأُضيف الطالب بلا ولي أمر'];
        }
        $made[] = $item;
    }
    db()->commit();
    out(['ok' => true, 'made' => $made, 'skipped' => $skipped]);
}

/* ================================================================ المطوّر (حساب مخفي لا يظهر لأحد) */
case 'dev.ui': { dev_only(); $js = @file_get_contents(__DIR__ . '/lib/dev-ui.js'); if ($js === false) fail('ملف لوحة المطوّر غير موجود', 500); out(['ok' => true, 'js' => $js]); }
case 'dev.users': {
    dev_only();
    $qq = trim((string) arg('q', '')); $p = [];
    $where = "u.role <> 'dev'";
    if ($qq !== '') { $where .= ' AND (u.name LIKE ? OR u.phone LIKE ? OR i.name LIKE ?)'; $pn = login_norm($qq); $p = ["%$qq%", $pn !== '' ? "%$pn%" : "%$qq%", "%$qq%"]; }
    $rows = all("SELECT u.id, u.name, u.phone, u.role, u.active, u.last_seen, i.name inst, h.name halaqa FROM users u LEFT JOIN institutions i ON i.id = u.inst_id LEFT JOIN halaqat h ON h.id = u.halaqa_id
        WHERE $where ORDER BY CASE u.role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 WHEN 'teacher' THEN 2 WHEN 'parent' THEN 3 ELSE 4 END, u.name LIMIT 60", $p);
    foreach ($rows as &$x) $x['role_name'] = ROLES[$x['role']] ?? $x['role'];
    unset($x);
    out(['ok' => true, 'users' => ints($rows, ['id', 'active', 'last_seen'])]);
}
case 'dev.view': {
    $me = dev_only();
    $u = one("SELECT * FROM users WHERE id = ? AND role <> 'dev'", [(int) arg('id')]); if (!$u) fail('المستخدم غير موجود', 404);
    q('DELETE FROM tokens WHERE imp > 0 AND created < ?', [now() - 12 * 3600]); // رموز الرؤية القديمة
    out(['ok' => true, 'token' => issue_token((int) $u['id'], (int) $me['id']), 'user' => public_user($u)]);
}
case 'dev.version': {
    dev_only();
    $man = json_decode((string) @file_get_contents(__DIR__ . '/lib/manifest.json'), true) ?: [];
    $files = []; $bad = 0; $missing = 0;
    foreach (($man['files'] ?? []) as $path => $md5) {
        $f = T_ROOT . '/' . $path;
        if (!is_file($f)) { $files[] = ['path' => $path, 'state' => 'ناقص']; $missing++; continue; }
        if (md5_file($f) !== $md5) { $files[] = ['path' => $path, 'state' => 'مختلف']; $bad++; }
    }
    $c = cfg();
    $ota = (string) @file_get_contents(T_ROOT . '/www/ota.txt');
    $otaWeb = preg_match('/^web (\d+)$/m', $ota, $om) ? (int) $om[1] : 0;
    $otaNative = preg_match('/^native (\d+)$/m', $ota, $om) ? (int) $om[1] : 0;
    out(['ok' => true, 'version' => T_VERSION, 'ota_web' => $otaWeb, 'ota_native' => $otaNative, 'ota_signed' => is_file(T_ROOT . '/www/ota.sig'), 'files_version' => $man['version'] ?? '', 'built' => $man['built'] ?? '',
        'schema' => (int) setting('schema', '1'), 'schema_code' => T_SCHEMA, 'checked' => count($man['files'] ?? []), 'bad' => $bad, 'missing' => $missing, 'files' => array_slice($files, 0, 200),
        'env' => [
            ['نسخة PHP', PHP_VERSION, version_compare(PHP_VERSION, '8.1', '>=')],
            ['قاعدة البيانات', ($c['driver'] ?? 'mysql') === 'sqlite' ? 'SQLite' : 'MySQL ' . db()->getAttribute(PDO::ATTR_SERVER_VERSION), true],
            ['فك ملفات zip (ZipArchive)', class_exists('ZipArchive') ? 'متاح' : 'غير متاح', class_exists('ZipArchive')],
            ['cURL (للدفع)', function_exists('curl_init') ? 'متاح' : 'غير متاح', function_exists('curl_init')],
            ['mbstring', extension_loaded('mbstring') ? 'متاح' : 'غير متاح', extension_loaded('mbstring')],
            ['الكتابة في مجلد المنصة (للتحديث)', is_writable(T_ROOT . '/server') ? 'ممكنة' : 'غير ممكنة', is_writable(T_ROOT . '/server')],
            ['الكتابة في مجلد data', is_writable(T_DATA) ? 'ممكنة' : 'غير ممكنة', is_writable(T_DATA)],
            ['أقصى حجم رفع', ini_get('upload_max_filesize') . ' / ' . ini_get('post_max_size'), true],
            ['الاتصال الآمن (https)', str_starts_with(base_url(), 'https') ? 'مفعّل' : 'غير مفعّل', str_starts_with(base_url(), 'https')],
        ],
        'backups' => array_map('basename', array_slice(array_reverse(glob(T_DATA . '/backups/*.zip') ?: []), 0, 10))]);
}
case 'dev.update': {
    dev_only();
    if (!class_exists('ZipArchive')) fail('الاستضافة لا تدعم فك ملفات zip (ZipArchive). فعّلها من إعدادات PHP.');
    $up = $_FILES['file'] ?? null;
    if (!$up || ($up['error'] ?? 1) !== UPLOAD_ERR_OK) fail('لم يصل الملف. ' . (($up['error'] ?? 0) === UPLOAD_ERR_INI_SIZE ? 'حجمه أكبر من المسموح في الاستضافة.' : 'اختر ملف التحديث ثم ارفعه.'));
    out(['ok' => true] + apply_update($up['tmp_name']));
}

case 'app.latest': out(['ok' => true] + apk_public());
case 'dev.app': {
    dev_only();
    $ota = (string) @file_get_contents(T_ROOT . '/www/ota.txt');
    out(['ok' => true, 'apk' => apk_info() ? apk_public() + ['src' => apk_info()['src'] ?? ''] : null, 'repo' => setting('github_repo', 'vallystar1/taleen'),
        'ota_web' => preg_match('/^web (\d+)$/m', $ota, $m1) ? (int) $m1[1] : 0, 'ota_native' => preg_match('/^native (\d+)$/m', $ota, $m2) ? (int) $m2[1] : 0, 'ota_signed' => is_file(T_ROOT . '/www/ota.sig'),
        'max_upload' => ini_get('upload_max_filesize') . ' / ' . ini_get('post_max_size')]);
}
case 'dev.app.upload': {
    dev_only();
    $up = $_FILES['file'] ?? null;
    if (!$up || ($up['error'] ?? 1) !== UPLOAD_ERR_OK) fail('لم يصل الملف. ' . (in_array($up['error'] ?? 0, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 'حجمه أكبر من المسموح في الاستضافة؛ استعمل «جلب من GitHub».' : 'اختر ملف التطبيق ثم ارفعه.'));
    $a = apk_install($up['tmp_name'], (int) arg('code', 0), (string) arg('name', ''), (string) arg('notes', ''), (string) arg('force', '') === '1', 'رفع يدوي');
    out(['ok' => true, 'apk' => apk_public()]);
}
case 'dev.app.github': {
    dev_only();
    @set_time_limit(300);
    $repo = trim((string) arg('repo', setting('github_repo', 'vallystar1/taleen')));
    if (!preg_match('#^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$#', $repo)) fail('اسم المستودع غير صحيح');
    set_setting('github_repo', $repo);
    $rel = json_decode(http_get("https://api.github.com/repos/$repo/releases/latest"), true);
    if (!is_array($rel) || empty($rel['tag_name'])) fail('لم أجد إصدارًا منشورًا على GitHub');
    if (!preg_match('/(\d+)$/', (string) $rel['tag_name'], $m)) fail('رقم الإصدار على GitHub غير مفهوم: ' . $rel['tag_name']);
    $code = (int) $m[1];
    $asset = null; foreach (($rel['assets'] ?? []) as $x) if (($x['name'] ?? '') === 'taleen.apk') $asset = $x;
    if (!$asset) fail('الإصدار ' . $rel['tag_name'] . ' ليس فيه taleen.apk');
    $cur = apk_info();
    if ($cur && (int) $cur['code'] >= $code && arg('again', '') !== '1') fail('أحدث نسخة على GitHub (' . $code . ') موجودة على المنصة بالفعل');
    $tmp = tempnam(sys_get_temp_dir(), 'apk');
    try { http_get((string) $asset['browser_download_url'], $tmp, 240); apk_install($tmp, $code, (string) $rel['tag_name'], (string) arg('notes', ''), (string) arg('force', '') === '1', 'GitHub ' . $rel['tag_name']); }
    finally { @unlink($tmp); }
    out(['ok' => true, 'apk' => apk_public()]);
}
case 'dev.app.save': {
    dev_only();
    $a = apk_info(); if (!$a) fail('لا يوجد ملف تطبيق على المنصة');
    $a['notes'] = mb_substr(trim((string) arg('notes', '')), 0, 1500); $a['force'] = (string) arg('force', '') === '1' || arg('force') === true;
    set_setting('app_apk', json_encode($a, JSON_UNESCAPED_UNICODE));
    out(['ok' => true, 'apk' => apk_public()]);
}
case 'dev.app.remove': {
    dev_only();
    set_setting('app_apk', ''); @unlink(APK_DIR . '/taleen.apk');
    out(['ok' => true]);
}

default: if (str_starts_with($r, 'live.')) live_route($r); fail('طلب غير معروف', 404);
}
