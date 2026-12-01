<?php
/* تالين — نواة الخادم: الإعدادات، وقاعدة البيانات، والأدوات، والدخول والصلاحيات. */
declare(strict_types=1);

const T_VERSION = '2.4.1';
const T_SCHEMA = 4; // رقم مخطط قاعدة البيانات — يزيد مع كل تعديل على الجداول
define('T_DATA', dirname(__DIR__) . '/data');
define('T_ROOT', dirname(__DIR__, 2)); // جذر المنصة (فيه server وwww)
define('T_CONFIG', T_DATA . '/config.php');

function cfg(): array {
    static $c = null;
    if ($c === null) $c = is_file(T_CONFIG) ? (require T_CONFIG) : [];
    return $c;
}

function db(): PDO {
    static $pdo = null;
    if ($pdo) return $pdo;
    $c = cfg();
    if (!$c) throw new RuntimeException('not_installed');
    $pdo = db_connect($c);
    return $pdo;
}

function db_connect(array $c): PDO {
    if (($c['driver'] ?? 'mysql') === 'sqlite') {
        $pdo = new PDO('sqlite:' . $c['path']);
        $pdo->exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
    } else {
        $pdo = new PDO("mysql:host={$c['host']};dbname={$c['name']};charset=utf8mb4", $c['user'], $c['pass']);
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    return $pdo;
}

function q(string $sql, array $p = []): PDOStatement { $s = db()->prepare($sql); $s->execute($p); return $s; }
function one(string $sql, array $p = []): ?array { $r = q($sql, $p)->fetch(); return $r ?: null; }
function all(string $sql, array $p = []): array { return q($sql, $p)->fetchAll(); }
function val(string $sql, array $p = []) { $r = q($sql, $p)->fetchColumn(); return $r === false ? null : $r; }
function ins(string $table, array $row): int {
    $k = array_keys($row);
    q("INSERT INTO $table (" . implode(',', $k) . ') VALUES (' . implode(',', array_fill(0, count($k), '?')) . ')', array_values($row));
    return (int) db()->lastInsertId();
}
function upd(string $table, array $row, string $where, array $p): void {
    if (!$row) return;
    $set = implode(',', array_map(fn($k) => "$k = ?", array_keys($row)));
    q("UPDATE $table SET $set WHERE $where", array_merge(array_values($row), $p));
}

/* ---------------------------------------------------------------- مخطط قاعدة البيانات */
function schema(string $driver, ?string $only = null): array|string {
    $ID = $driver === 'sqlite' ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT AUTO_INCREMENT PRIMARY KEY';
    $END = $driver === 'sqlite' ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    $t = [
        "settings (k VARCHAR(64) PRIMARY KEY, v TEXT)",
        "institutions (id $ID, name VARCHAR(190) NOT NULL, kind VARCHAR(30) DEFAULT 'مؤسسة', city VARCHAR(100) DEFAULT '', phone VARCHAR(30) DEFAULT '',
            seats INT DEFAULT 10, expires INT DEFAULT 0, plan VARCHAR(100) DEFAULT 'تجربة مجانية', active INT DEFAULT 1, settings TEXT, created INT)",
        "users (id $ID, inst_id INT DEFAULT NULL, role VARCHAR(12) NOT NULL, name VARCHAR(190) NOT NULL, phone VARCHAR(30) NOT NULL, pass VARCHAR(255) NOT NULL,
            halaqa_id INT DEFAULT NULL, active INT DEFAULT 1, created INT, last_seen INT DEFAULT 0, UNIQUE (phone))",
        "tokens (token VARCHAR(64) PRIMARY KEY, user_id INT NOT NULL, created INT, last INT, agent VARCHAR(190) DEFAULT '', imp INT DEFAULT 0)",
        "halaqat (id $ID, inst_id INT NOT NULL, teacher_id INT DEFAULT NULL, name VARCHAR(190) NOT NULL, riwaya VARCHAR(12) DEFAULT 'hafs', schedule VARCHAR(190) DEFAULT '', created INT)",
        "parent_links (parent_id INT NOT NULL, student_id INT NOT NULL, PRIMARY KEY (parent_id, student_id))",
        "assignments (id $ID, inst_id INT NOT NULL, halaqa_id INT DEFAULT NULL, student_id INT DEFAULT NULL, teacher_id INT NOT NULL, kind VARCHAR(20) DEFAULT 'حفظ',
            riwaya VARCHAR(12) DEFAULT 'hafs', s INT NOT NULL, a1 INT NOT NULL, a2 INT NOT NULL, due INT DEFAULT 0, pass_pct INT DEFAULT 90, note TEXT, created INT, plan_id INT DEFAULT NULL)",
        "memo_plans (id $ID, inst_id INT NOT NULL, teacher_id INT NOT NULL, student_id INT NOT NULL, name VARCHAR(190) DEFAULT '', kind VARCHAR(20) DEFAULT 'حفظ', riwaya VARCHAR(12) DEFAULT 'hafs',
            from_g INT NOT NULL, to_g INT NOT NULL, cur_g INT NOT NULL, per_day INT NOT NULL, days VARCHAR(20) DEFAULT '0,1,2,3,4,5,6', pass_pct INT DEFAULT 90, active INT DEFAULT 1, last_day VARCHAR(10) DEFAULT '', created INT)",
        "live_sessions (id $ID, inst_id INT NOT NULL, teacher_id INT NOT NULL, student_id INT NOT NULL, status VARCHAR(10) DEFAULT 'waiting', channel VARCHAR(64) DEFAULT '',
            riwaya VARCHAR(12) DEFAULT 'hafs', s INT NOT NULL, a1 INT NOT NULL, a2 INT NOT NULL, assignment_id INT DEFAULT NULL, marks TEXT, hint VARCHAR(255) DEFAULT '', hint_seq INT DEFAULT 0,
            requested INT, started INT DEFAULT 0, ended INT DEFAULT 0, ping_t INT DEFAULT 0, ping_s INT DEFAULT 0, session_id INT DEFAULT NULL)",
        "assignment_done (assignment_id INT NOT NULL, student_id INT NOT NULL, pct INT, t INT, PRIMARY KEY (assignment_id, student_id))",
        "sessions (id $ID, student_id INT NOT NULL, inst_id INT, t INT, riwaya VARCHAR(12), s INT, a1 INT, a2 INT, mode VARCHAR(12), pct INT, grade VARCHAR(30),
            errs INT, words INT, dur INT, log MEDIUMTEXT, assignment_id INT DEFAULT NULL, note TEXT, client_id VARCHAR(40), created INT)",
        "attendance (halaqa_id INT NOT NULL, student_id INT NOT NULL, day VARCHAR(10) NOT NULL, status VARCHAR(10) NOT NULL, PRIMARY KEY (halaqa_id, student_id, day))",
        "certificates (id $ID, code VARCHAR(16) NOT NULL, student_id INT NOT NULL, inst_id INT NOT NULL, title VARCHAR(255) NOT NULL, detail TEXT, issued_by INT, created INT, UNIQUE (code))",
        "plans (id $ID, name VARCHAR(100) NOT NULL, seats INT NOT NULL, months INT NOT NULL, price INT NOT NULL, active INT DEFAULT 1)",
        "codes (code VARCHAR(24) PRIMARY KEY, plan_id INT, seats INT NOT NULL, months INT NOT NULL, note VARCHAR(190) DEFAULT '', created INT, used_inst INT DEFAULT NULL, used_at INT DEFAULT NULL)",
        "payments (id $ID, inst_id INT NOT NULL, plan_id INT NOT NULL, amount INT NOT NULL, ref VARCHAR(64) NOT NULL, status VARCHAR(12) DEFAULT 'pending', tx VARCHAR(64) DEFAULT '', created INT, paid_at INT DEFAULT NULL, UNIQUE (ref))",
        "notices (id $ID, user_id INT NOT NULL, text TEXT, created INT, seen INT DEFAULT 0)",
        "login_fail (ip VARCHAR(64) NOT NULL, t INT NOT NULL)",
    ];
    $out = array_map(fn($x) => "CREATE TABLE IF NOT EXISTS $x$END", $t);
    if ($only !== null) { foreach ($t as $k => $x) if (str_starts_with($x, "$only ")) return "$x$END"; return ''; }
    foreach (['sessions (student_id, t)', 'users (inst_id, role)', 'assignments (halaqa_id)', 'notices (user_id, seen)', 'memo_plans (student_id)', 'live_sessions (teacher_id, status)'] as $i => $ix)
        $out[] = "CREATE INDEX ix$i ON $ix";
    return $out;
}

/* ترقية قاعدة البيانات بعد التحديث: كل رقم فيه أوامر تُنفَّذ مرة واحدة، والمثبَّت حديثًا يبدأ من T_SCHEMA */
function schema_table(string $name): string { return schema((cfg()['driver'] ?? 'mysql') === 'sqlite' ? 'sqlite' : 'mysql', $name); }
function migrations(): array {
    return [
        2 => ['ALTER TABLE tokens ADD COLUMN imp INT DEFAULT 0'],
        3 => ['ALTER TABLE assignments ADD COLUMN plan_id INT DEFAULT NULL', 'CREATE TABLE IF NOT EXISTS ' . schema_table('memo_plans')],
        4 => ['CREATE TABLE IF NOT EXISTS ' . schema_table('live_sessions')],
    ];
}
function migrate(): array {
    $cur = (int) setting('schema', '1'); $done = [];
    if ($cur >= T_SCHEMA) return $done;
    foreach (migrations() as $v => $sqls) {
        if ($v <= $cur) continue;
        foreach ($sqls as $sql) {
            try { db()->exec($sql); $done[] = $sql; }
            catch (PDOException $e) { if (!preg_match('/duplicate|exists/i', $e->getMessage())) throw $e; }
        }
        set_setting('schema', (string) $v);
    }
    return $done;
}

/* ---------------------------------------------------------------- أدوات */
function now(): int { return time(); }
function out($data, int $code = 200): never {
    http_response_code($code);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function fail(string $msg, int $code = 400): never { out(['ok' => false, 'error' => $msg], $code); }
function input(): array {
    static $in = null;
    if ($in === null) {
        $raw = file_get_contents('php://input') ?: '';
        $in = json_decode($raw, true);
        if (!is_array($in)) $in = $_POST ?: [];
    }
    return $in;
}
function arg(string $k, $def = null) { $in = input(); return array_key_exists($k, $in) ? $in[$k] : ($_GET[$k] ?? $def); }
function need(string $k): string { $v = trim((string) arg($k, '')); if ($v === '') fail("الحقل «" . field_name($k) . "» مطلوب"); return $v; }
function field_name(string $k): string {
    return ['name' => 'الاسم', 'phone' => 'رقم الهاتف', 'pass' => 'كلمة المرور', 'inst_name' => 'اسم المؤسسة', 'code' => 'الكود', 'title' => 'العنوان'][$k] ?? $k;
}
function phone_norm(string $p): string {
    $p = strtr($p, ['٠' => '0', '١' => '1', '٢' => '2', '٣' => '3', '٤' => '4', '٥' => '5', '٦' => '6', '٧' => '7', '٨' => '8', '٩' => '9']);
    $p = preg_replace('/[^0-9+]/', '', $p);
    if (str_starts_with($p, '+')) $p = substr($p, 1);
    if (str_starts_with($p, '00')) $p = substr($p, 2);
    if (preg_match('/^01\d{9}$/', $p)) $p = '2' . $p; // رقم مصري محلي
    elseif (preg_match('/^1[0125]\d{8}$/', $p)) $p = '20' . $p; // رقم مصري سقط صفره الأول (من Excel مثلًا)
    return $p;
}
function rand_code(int $n, string $abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'): string {
    $s = ''; for ($i = 0; $i < $n; $i++) $s .= $abc[random_int(0, strlen($abc) - 1)]; return $s;
}
function setting(string $k, $def = '') { $v = val('SELECT v FROM settings WHERE k = ?', [$k]); return $v === null ? $def : $v; }
function set_setting(string $k, string $v): void {
    if (val('SELECT 1 FROM settings WHERE k = ?', [$k])) q('UPDATE settings SET v = ? WHERE k = ?', [$v, $k]);
    else ins('settings', ['k' => $k, 'v' => $v]);
}
function base_url(): string {
    $u = setting('base_url', '');
    if ($u) return rtrim($u, '/');
    $https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    return ($https ? 'https' : 'http') . '://' . ($_SERVER['HTTP_HOST'] ?? 'localhost') . rtrim(dirname($_SERVER['SCRIPT_NAME'] ?? '/'), '/');
}
function notify(int $uid, string $text): void { ins('notices', ['user_id' => $uid, 'text' => $text, 'created' => now()]); }

/* ---------------------------------------------------------------- الدخول والصلاحيات */
const ROLES = ['owner' => 'مالك المنصة', 'admin' => 'مدير المؤسسة', 'teacher' => 'محفّظ', 'student' => 'طالب', 'parent' => 'ولي أمر'];

function token_hash(string $t): string { return hash('sha256', $t); }
/* $imp: رمز «الرؤية بعين المستخدم» — رقم المطوّر الذي فتحه. لا يغيّر آخر دخول المستخدم ولا يعلّم إشعاراته مقروءة */
function issue_token(int $uid, int $imp = 0): string {
    $t = bin2hex(random_bytes(24));
    ins('tokens', ['token' => token_hash($t), 'user_id' => $uid, 'created' => now(), 'last' => now(), 'agent' => substr($_SERVER['HTTP_USER_AGENT'] ?? '', 0, 180), 'imp' => $imp]);
    return $t;
}
function is_imp(): bool { $u = me(false); return $u && !empty($u['_imp']); }
function bearer(): string {
    $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!$h && function_exists('getallheaders')) foreach (getallheaders() as $k => $v) if (strtolower($k) === 'authorization') $h = $v;
    if (preg_match('/Bearer\s+([a-f0-9]{48})/i', $h, $m)) return $m[1];
    $t = (string) arg('token', '');
    return preg_match('/^[a-f0-9]{48}$/', $t) ? $t : '';
}
function me(bool $required = true): ?array {
    static $u = false;
    if ($u === false) {
        $u = null; $t = bearer();
        if ($t) {
            $row = one('SELECT u.*, k.imp AS _imp FROM tokens k JOIN users u ON u.id = k.user_id WHERE k.token = ? AND (u.active = 1 OR k.imp > 0)', [token_hash($t)]);
            if ($row) {
                $u = $row;
                if (empty($row['_imp']) && now() - (int) $row['last_seen'] > 300) { q('UPDATE users SET last_seen = ? WHERE id = ?', [now(), $row['id']]); q('UPDATE tokens SET last = ? WHERE token = ?', [now(), token_hash($t)]); }
            }
        }
    }
    if (!$u && $required) fail('سجّل الدخول أولًا', 401);
    return $u;
}
function role(string ...$roles): array {
    $u = me();
    // المطوّر يدخل كل ما يدخله مالك المنصة، وأبوابه الخاصة. وصفحات المؤسسات يراها بعين أصحابها
    $ok = in_array($u['role'], $roles, true) || ($u['role'] === 'dev' && in_array('owner', $roles, true));
    if (!$ok) fail('ليست لديك صلاحية لهذا', 403);
    return $u;
}
function public_user(array $u): array {
    return ['id' => (int) $u['id'], 'name' => $u['name'], 'phone' => $u['phone'], 'role' => $u['role'], 'role_name' => $u['role'] === 'dev' ? 'المطوّر' : (ROLES[$u['role']] ?? $u['role']),
        'inst_id' => $u['inst_id'] ? (int) $u['inst_id'] : null, 'halaqa_id' => $u['halaqa_id'] ? (int) $u['halaqa_id'] : null];
}

/* المستخدم الهدف يجب أن يكون في مؤسسة المدير، أو في حلقات المحفّظ، أو ابنًا لولي الأمر */
function can_see_student(array $me, int $sid): array {
    $s = one("SELECT * FROM users WHERE id = ? AND role = 'student'", [$sid]);
    if (!$s) fail('الطالب غير موجود', 404);
    $ok = match ($me['role']) {
        'owner', 'dev' => true,
        'admin' => (int) $s['inst_id'] === (int) $me['inst_id'],
        'teacher' => (bool) val('SELECT 1 FROM halaqat WHERE id = ? AND teacher_id = ?', [$s['halaqa_id'], $me['id']]),
        'parent' => (bool) val('SELECT 1 FROM parent_links WHERE parent_id = ? AND student_id = ?', [$me['id'], $sid]),
        'student' => (int) $me['id'] === $sid,
        default => false,
    };
    if (!$ok) fail('هذا الطالب ليس ضمن صلاحيتك', 403);
    return $s;
}

/* ---------------------------------------------------------------- الاشتراك */
function inst_status(int $iid): array {
    $i = one('SELECT * FROM institutions WHERE id = ?', [$iid]);
    if (!$i) return ['active' => false, 'reason' => 'المؤسسة غير موجودة'];
    $students = (int) val("SELECT COUNT(*) FROM users WHERE inst_id = ? AND role = 'student' AND active = 1", [$iid]);
    $left = (int) $i['expires'] - now();
    return [
        'active' => $i['active'] && $left > 0, 'expires' => (int) $i['expires'], 'days_left' => max(0, (int) ceil($left / 86400)),
        'seats' => (int) $i['seats'], 'students' => $students, 'plan' => $i['plan'],
        'reason' => !$i['active'] ? 'أوقف مالك المنصة هذه المؤسسة' : ($left <= 0 ? 'انتهى الاشتراك' : ''),
    ];
}
/* إضافة مدة ومقاعد إلى مؤسسة: المدة تُضاف إلى ما بقي، والمقاعد تأخذ الأكبر */
function extend_inst(int $iid, int $months, int $seats, string $plan): void {
    $i = one('SELECT * FROM institutions WHERE id = ?', [$iid]);
    $from = max(now(), (int) $i['expires']);
    $to = strtotime("+$months months", $from);
    upd('institutions', ['expires' => $to, 'seats' => max($seats, (int) $i['seats']), 'plan' => $plan, 'active' => 1], 'id = ?', [$iid]);
    foreach (all("SELECT id FROM users WHERE inst_id = ? AND role = 'admin'", [$iid]) as $a)
        notify((int) $a['id'], "تم تفعيل اشتراك «{$plan}»: {$seats} طالبًا حتى " . date('Y-m-d', $to));
}

/* ---------------------------------------------------------------- Paymob */
function paymob_ready(): bool { return setting('paymob_secret') !== '' && setting('paymob_public') !== '' && setting('paymob_integrations') !== ''; }
function paymob_intention(array $inst, array $plan, array $user, string $ref): array {
    $ids = array_values(array_filter(array_map('intval', preg_split('/[,\s]+/', setting('paymob_integrations')))));
    $parts = preg_split('/\s+/', trim($user['name']));
    $body = [
        'amount' => (int) $plan['price'] * 100, 'currency' => 'EGP', 'payment_methods' => $ids,
        'items' => [['name' => 'اشتراك تالين — ' . $plan['name'], 'amount' => (int) $plan['price'] * 100, 'description' => $plan['seats'] . ' طالب لمدة ' . $plan['months'] . ' شهر', 'quantity' => 1]],
        'billing_data' => ['first_name' => $parts[0] ?: 'Taleen', 'last_name' => $parts[1] ?? 'Client', 'phone_number' => '+' . $user['phone'],
            'email' => setting('paymob_email', 'billing@example.com'), 'country' => 'EG', 'city' => $inst['city'] ?: 'NA', 'street' => 'NA', 'building' => 'NA', 'floor' => 'NA', 'apartment' => 'NA'],
        'special_reference' => $ref,
        'notification_url' => base_url() . '/api.php?r=pay.webhook',
        'redirection_url' => base_url() . '/api.php?r=pay.return',
    ];
    $ch = curl_init('https://accept.paymob.com/v1/intention/');
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30,
        CURLOPT_HTTPHEADER => ['Authorization: Token ' . setting('paymob_secret'), 'Content-Type: application/json'],
        CURLOPT_POSTFIELDS => json_encode($body, JSON_UNESCAPED_UNICODE)]);
    $res = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
    $j = json_decode((string) $res, true);
    if ($code >= 300 || empty($j['client_secret'])) fail('تعذّر إنشاء عملية الدفع عند Paymob. تأكد من المفاتيح وأرقام وسائل الدفع. (' . $code . ')', 502);
    return ['url' => 'https://accept.paymob.com/unifiedcheckout/?publicKey=' . urlencode(setting('paymob_public')) . '&clientSecret=' . urlencode($j['client_secret'])];
}
/* التحقق من توقيع Paymob (HMAC-SHA512) على كائن المعاملة */
function paymob_hmac_ok(array $obj, string $hmac): bool {
    $secret = setting('paymob_hmac'); if (!$secret || !$hmac) return false;
    $b = fn($v) => is_bool($v) ? ($v ? 'true' : 'false') : (string) ($v ?? '');
    $keys = ['amount_cents', 'created_at', 'currency', 'error_occured', 'has_parent_transaction', 'id', 'integration_id', 'is_3d_secure', 'is_auth', 'is_capture',
        'is_refunded', 'is_standalone_payment', 'is_voided', 'order.id', 'owner', 'pending', 'source_data.pan', 'source_data.sub_type', 'source_data.type', 'success'];
    $s = '';
    foreach ($keys as $k) { $v = $obj; foreach (explode('.', $k) as $p) $v = is_array($v) ? ($v[$p] ?? null) : null; $s .= $b($v); }
    return hash_equals(hash_hmac('sha512', $s, $secret), strtolower($hmac));
}
/* في الإرجاع (GET) تأتي الحقول مسطّحة: order و source_data.pan ... */
function paymob_flat_to_obj(array $g): array {
    $o = $g; $o['order'] = ['id' => $g['order'] ?? '', 'merchant_order_id' => $g['merchant_order_id'] ?? ''];
    $o['source_data'] = ['pan' => $g['source_data_pan'] ?? $g['source_data.pan'] ?? '', 'sub_type' => $g['source_data_sub_type'] ?? $g['source_data.sub_type'] ?? '', 'type' => $g['source_data_type'] ?? $g['source_data.type'] ?? ''];
    foreach ($o as $k => $v) if ($v === 'true' || $v === 'false') $o[$k] = $v === 'true';
    return $o;
}
function settle_payment(string $ref, string $tx, bool $success): ?array {
    $p = one('SELECT * FROM payments WHERE ref = ?', [$ref]);
    if (!$p || $p['status'] === 'paid') return $p;
    if (!$success) { q("UPDATE payments SET status = 'failed', tx = ? WHERE id = ? AND status <> 'paid'", [$tx, $p['id']]); return $p; }
    // تحديث مشروط: لو وصل الإشعار مرتين في نفس اللحظة، واحد بس ينجح فيُضاف الاشتراك مرة واحدة
    $st = q("UPDATE payments SET status = 'paid', tx = ?, paid_at = ? WHERE id = ? AND status <> 'paid'", [$tx, now(), $p['id']]);
    if ($st->rowCount() !== 1) return one('SELECT * FROM payments WHERE id = ?', [$p['id']]);
    $plan = one('SELECT * FROM plans WHERE id = ?', [$p['plan_id']]);
    extend_inst((int) $p['inst_id'], (int) $plan['months'], (int) $plan['seats'], $plan['name']);
    return one('SELECT * FROM payments WHERE id = ?', [$p['id']]);
}
