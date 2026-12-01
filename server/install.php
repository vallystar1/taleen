<?php
/* تالين — معالج التثبيت: يُفتح مرة واحدة بعد رفع الملفات، ثم يُغلق نفسه. */
declare(strict_types=1);
require __DIR__ . '/lib/core.php';

$done = is_file(T_CONFIG);
$err = ''; $ok = false;
$f = fn($k, $d = '') => htmlspecialchars((string) ($_POST[$k] ?? $d), ENT_QUOTES);

/* منصة مثبّتة من إصدار قديم بلا حساب مطوّر: يُضاف مرة واحدة ببيانات مالك المنصة، ثم يختفي هذا النموذج */
$needDev = false; $devOk = false;
if ($done) {
    try { $needDev = !val("SELECT 1 FROM users WHERE role = 'dev'"); } catch (Throwable $e) { $needDev = false; }
    if ($needDev && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST' && isset($_POST['add_dev'])) {
        try {
            $o = one("SELECT * FROM users WHERE role = 'owner' AND phone = ?", [phone_norm((string) ($_POST['owner_phone'] ?? ''))]);
            if (!$o || !password_verify((string) ($_POST['owner_pass'] ?? ''), $o['pass'])) throw new RuntimeException('بيانات مالك المنصة غير صحيحة');
            $devLogin = strtolower(preg_replace('/[^A-Za-z0-9_.]/', '', (string) ($_POST['dev_login'] ?? '')));
            if (strlen($devLogin) < 4 || !preg_match('/[a-z]/', $devLogin)) throw new RuntimeException('اسم دخول المطوّر أربعة أحرف إنجليزية على الأقل');
            if (mb_strlen((string) ($_POST['dev_pass'] ?? '')) < 8) throw new RuntimeException('كلمة مرور المطوّر ثمانية أحرف على الأقل');
            if (val('SELECT 1 FROM users WHERE phone = ?', [$devLogin])) throw new RuntimeException('اسم الدخول مستعمل');
            ins('users', ['inst_id' => null, 'role' => 'dev', 'name' => trim((string) ($_POST['dev_name'] ?? '')) ?: 'المطوّر', 'phone' => $devLogin, 'pass' => password_hash((string) $_POST['dev_pass'], PASSWORD_DEFAULT), 'created' => time()]);
            $devOk = true; $needDev = false;
        } catch (Throwable $e) { $err = $e->getMessage(); }
    }
}

if (!$done && ($_SERVER['REQUEST_METHOD'] ?? '') === 'POST') {
    try {
        $driver = ($_POST['driver'] ?? 'mysql') === 'sqlite' ? 'sqlite' : 'mysql';
        $c = $driver === 'sqlite'
            ? ['driver' => 'sqlite', 'path' => T_DATA . '/taleen.sqlite']
            : ['driver' => 'mysql', 'host' => trim((string) (($_POST['host'] ?? '') ?: 'localhost')), 'name' => trim((string) ($_POST['db'] ?? '')), 'user' => trim((string) ($_POST['user'] ?? '')), 'pass' => (string) ($_POST['pass'] ?? '')];
        foreach (['owner_name' => 'اسمك', 'owner_phone' => 'رقم هاتفك', 'owner_pass' => 'كلمة المرور'] as $k => $l) if (trim($_POST[$k] ?? '') === '') throw new RuntimeException("الحقل «{$l}» مطلوب");
        if (mb_strlen((string) $_POST['owner_pass']) < 8) throw new RuntimeException('كلمة مرور المالك ثمانية أحرف على الأقل');
        $devLogin = strtolower(preg_replace('/[^A-Za-z0-9_.]/', '', (string) ($_POST['dev_login'] ?? '')));
        if ($devLogin !== '' && (strlen($devLogin) < 4 || !preg_match('/[a-z]/', $devLogin))) throw new RuntimeException('اسم دخول المطوّر أربعة أحرف إنجليزية على الأقل');
        if ($devLogin !== '' && mb_strlen((string) ($_POST['dev_pass'] ?? '')) < 8) throw new RuntimeException('كلمة مرور المطوّر ثمانية أحرف على الأقل');
        if (!is_writable(T_DATA)) throw new RuntimeException('مجلد data غير قابل للكتابة. اجعل صلاحياته 755 من مدير الملفات.');
        $pdo = db_connect($c);
        foreach (schema($driver) as $sql) { try { $pdo->exec($sql); } catch (PDOException $e) { if (!str_contains($sql, 'CREATE INDEX')) throw $e; } }
        $phone = phone_norm($_POST['owner_phone']);
        $st = $pdo->prepare('INSERT INTO users (inst_id, role, name, phone, pass, created) VALUES (NULL, ?, ?, ?, ?, ?)');
        $st->execute(['owner', trim($_POST['owner_name']), $phone, password_hash($_POST['owner_pass'], PASSWORD_DEFAULT), time()]);
        if ($devLogin !== '') $st->execute(['dev', trim((string) ($_POST['dev_name'] ?? '')) ?: 'المطوّر', $devLogin, password_hash((string) $_POST['dev_pass'], PASSWORD_DEFAULT), time()]);
        $set = $pdo->prepare('INSERT INTO settings (k, v) VALUES (?, ?)');
        foreach (['site_name' => trim((string) (($_POST['site'] ?? '') ?: 'تالين')), 'open_register' => '1', 'trial_days' => '14', 'trial_seats' => '10', 'support_phone' => $phone, 'schema' => (string) T_SCHEMA] as $k => $v) $set->execute([$k, $v]);
        // باقات مبدئية — يعدّلها المالك من لوحته
        $pl = $pdo->prepare('INSERT INTO plans (name, seats, months, price, active) VALUES (?, ?, ?, ?, 1)');
        foreach ([['كُتّاب صغير — شهري', 30, 1, 300], ['كُتّاب — فصلي', 60, 3, 1500], ['مؤسسة — نصف سنوي', 200, 6, 6000], ['مؤسسة كبرى — سنوي', 1000, 12, 30000]] as $p) $pl->execute($p);
        $php = "<?php\n// أُنشئ بواسطة معالج التثبيت — لا ترفعه إلى جت هاب\nreturn " . var_export($c, true) . ";\n";
        if (file_put_contents(T_CONFIG, $php) === false) throw new RuntimeException('تعذّرت كتابة ملف الإعدادات');
        $ok = true; $done = true;
    } catch (Throwable $e) {
        $err = $e instanceof PDOException ? 'تعذّر الاتصال بقاعدة البيانات: تأكد من اسمها واسم مستخدمها وكلمة مرورها. (' . $e->getMessage() . ')' : $e->getMessage();
    }
}
?><!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>تثبيت منصة تالين</title>
<style>
body{font-family:"Segoe UI",Tahoma,sans-serif;background:#f2f5f3;color:#13201b;margin:0;line-height:1.8}
main{max-width:620px;margin:0 auto;padding:1rem}
h1{color:#0b6b52}fieldset{border:1px solid #d5e0da;border-radius:16px;margin:1rem 0;padding:.8rem 1rem;background:#fff}
legend{font-weight:700;color:#0b6b52;padding:0 .4rem}label{display:block;font-weight:600;margin-top:.6rem}
input,select{width:100%;min-height:46px;font:inherit;border:1px solid #cfdad4;border-radius:12px;padding:.2rem .7rem;box-sizing:border-box}
button{min-height:50px;font:inherit;font-weight:700;border:0;border-radius:14px;background:#0b6b52;color:#fff;padding:.3rem 1.4rem;margin-top:1rem}
.err{background:#fde8e6;color:#8a1c14;border-radius:12px;padding:.6rem 1rem}.ok{background:#e5f3ed;border-radius:12px;padding:.8rem 1rem}
small{color:#5a6b63;display:block}:focus-visible{outline:3px solid #e08a00;outline-offset:2px}
</style></head><body><main>
<h1>تثبيت منصة تالين</h1>
<?php if ($ok): ?>
  <div class="ok" role="alert"><h2>تم التثبيت بنجاح</h2>
  <p>أنشئت قاعدة البيانات وحساب المالك والباقات المبدئية. ادخل الآن إلى لوحة التحكم برقم هاتفك وكلمة المرور.</p>
  <p><a href="panel/">افتح لوحة التحكم</a></p></div>
<?php elseif ($done): ?>
  <p role="alert">المنصة مثبّتة من قبل، وهذه الصفحة مغلقة. <a href="panel/">افتح لوحة التحكم</a>.</p>
  <p><small>لإعادة التثبيت من الصفر احذف الملف data/config.php من مدير الملفات.</small></p>
  <?php if ($devOk): ?><p class="ok" role="alert">أُضيف حساب المطوّر.</p><?php endif; ?>
  <?php if ($needDev): ?>
  <?php if ($err): ?><p class="err" role="alert"><?= htmlspecialchars($err) ?></p><?php endif; ?>
  <form method="post"><input type="hidden" name="add_dev" value="1">
    <fieldset><legend>إضافة حساب المطوّر</legend>
      <small>لمرة واحدة: حساب الدعم الفني والتحديثات. يحتاج بيانات مالك المنصة للتأكيد.</small>
      <label for="owner_phone">رقم هاتف مالك المنصة</label><input id="owner_phone" name="owner_phone" dir="ltr" inputmode="tel" autocomplete="username">
      <label for="owner_pass">كلمة مرور مالك المنصة</label><input id="owner_pass" name="owner_pass" type="password" dir="ltr" autocomplete="current-password">
      <label for="dev_name">اسم المطوّر</label><input id="dev_name" name="dev_name" value="<?= $f('dev_name', 'Ahmed') ?>" dir="ltr">
      <label for="dev_login">اسم دخول المطوّر (حروف إنجليزية)</label><input id="dev_login" name="dev_login" value="<?= $f('dev_login') ?>" dir="ltr" autocomplete="off">
      <label for="dev_pass">كلمة مرور المطوّر (ثمانية أحرف على الأقل)</label><input id="dev_pass" name="dev_pass" type="password" dir="ltr" autocomplete="new-password">
    </fieldset>
    <button type="submit">أضف حساب المطوّر</button>
  </form>
  <?php endif; ?>
<?php else: ?>
  <p>املأ الحقول ثم اضغط «ثبّت». ستُفتح هذه الصفحة مرة واحدة فقط.</p>
  <?php if ($err): ?><p class="err" role="alert"><?= htmlspecialchars($err) ?></p><?php endif; ?>
  <form method="post">
    <fieldset><legend>قاعدة البيانات</legend>
      <small>أنشئها من لوحة هوستنجر: قواعد البيانات ← إدارة. ثم انسخ هنا اسمها واسم مستخدمها وكلمة مرورها.</small>
      <label for="driver">النوع</label><select id="driver" name="driver"><option value="mysql">MySQL (هوستنجر)</option><option value="sqlite" <?= ($_POST['driver'] ?? '') === 'sqlite' ? 'selected' : '' ?>>SQLite (تجربة على جهاز)</option></select>
      <label for="host">الخادم</label><input id="host" name="host" value="<?= $f('host', 'localhost') ?>" dir="ltr">
      <label for="db">اسم قاعدة البيانات</label><input id="db" name="db" value="<?= $f('db') ?>" dir="ltr" autocomplete="off">
      <label for="user">اسم مستخدم قاعدة البيانات</label><input id="user" name="user" value="<?= $f('user') ?>" dir="ltr" autocomplete="off">
      <label for="pass">كلمة مرور قاعدة البيانات</label><input id="pass" name="pass" type="password" dir="ltr" autocomplete="off">
    </fieldset>
    <fieldset><legend>حساب المالك (أنت)</legend>
      <label for="site">اسم المنصة</label><input id="site" name="site" value="<?= $f('site', 'تالين') ?>">
      <label for="owner_name">اسمك</label><input id="owner_name" name="owner_name" value="<?= $f('owner_name') ?>">
      <label for="owner_phone">رقم هاتفك (اسم الدخول)</label><input id="owner_phone" name="owner_phone" value="<?= $f('owner_phone') ?>" dir="ltr" inputmode="tel">
      <label for="owner_pass">كلمة المرور (ثمانية أحرف على الأقل)</label><input id="owner_pass" name="owner_pass" type="password" dir="ltr" autocomplete="new-password">
    </fieldset>
    <fieldset><legend>حساب المطوّر (اختياري)</legend>
      <small>حساب الدعم الفني والتحديثات. لا يظهر في المنصة لأي أحد، ويدخل من لوحة التحكم نفسها.</small>
      <label for="dev_name">الاسم</label><input id="dev_name" name="dev_name" value="<?= $f('dev_name', 'Ahmed') ?>" dir="ltr">
      <label for="dev_login">اسم الدخول (حروف إنجليزية)</label><input id="dev_login" name="dev_login" value="<?= $f('dev_login') ?>" dir="ltr" autocomplete="off">
      <label for="dev_pass">كلمة المرور (ثمانية أحرف على الأقل)</label><input id="dev_pass" name="dev_pass" type="password" dir="ltr" autocomplete="new-password">
    </fieldset>
    <button type="submit">ثبّت</button>
  </form>
<?php endif; ?>
</main></body></html>
