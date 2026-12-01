<?php
/* تالين — التسميع المباشر بالصوت عبر Agora (2.3.0).
   الطالب يطلب، والمحفّظ المتاح يقبل من قائمة الانتظار، ثم يدخلان قناة صوتية برمز يصدره الخادم.
   التصحيح يكتبه المحفّظ بالضغط على الكلمة، ويراه الطالب فورًا، وعند الإنهاء يُسجّل تسميعًا كاملًا. */
declare(strict_types=1);
require_once __DIR__ . '/agora.php';

function live_ready(): bool { return AgoraToken::valid(setting('agora_app_id')) && AgoraToken::valid(setting('agora_cert')); }
function live_teacher_on(int $tid): bool { return (int) setting("live_on:$tid", '0') >= now() - 45; }
function live_get(int $id, array $me): array {
    $x = one('SELECT * FROM live_sessions WHERE id = ?', [$id]);
    if (!$x) fail('الجلسة غير موجودة', 404);
    if ((int) $x['teacher_id'] !== (int) $me['id'] && (int) $x['student_id'] !== (int) $me['id']) fail('هذه الجلسة ليست لك', 403);
    return $x;
}
/* عدد كلمات المقطع، لحساب النسبة من عدد العلامات */
function live_words(string $riwaya, int $s, int $a1, int $a2): int {
    $r = preg_match('/^[a-z]{3,10}$/', $riwaya) ? $riwaya : 'hafs';
    $f = T_ROOT . "/www/data/$r.json"; if (!is_file($f)) return 0;
    $j = json_decode((string) file_get_contents($f), true); $A = $j[$s] ?? $j[(string) $s] ?? []; $n = 0;
    for ($a = $a1; $a <= $a2 && isset($A[$a - 1]); $a++) { $t = is_array($A[$a - 1]) ? (string) $A[$a - 1][1] : (string) $A[$a - 1]; $n += count(preg_split('/\s+/u', trim($t), -1, PREG_SPLIT_NO_EMPTY)); }
    return $n;
}
function grade_of(int $pct): string { return $pct >= 98 ? 'ممتاز' : ($pct >= 90 ? 'جيد جدًا' : ($pct >= 80 ? 'جيد' : ($pct >= 65 ? 'مقبول' : 'يحتاج إلى مراجعة'))); }
function live_public(array $x, array $me): array {
    $mine = (int) $x['teacher_id'] === (int) $me['id'];
    $peerT = $mine ? (int) $x['ping_s'] : (int) $x['ping_t'];
    return ['id' => (int) $x['id'], 'status' => $x['status'], 's' => (int) $x['s'], 'a1' => (int) $x['a1'], 'a2' => (int) $x['a2'], 'surah' => sname((int) $x['s']), 'riwaya' => $x['riwaya'],
        'marks' => json_decode((string) ($x['marks'] ?: '[]'), true) ?: [], 'hint' => $x['hint'], 'hint_seq' => (int) $x['hint_seq'],
        'started' => (int) $x['started'], 'peer_here' => $peerT >= now() - 20, 'session_id' => $x['session_id'] ? (int) $x['session_id'] : null,
        'result' => $x['session_id'] ? one('SELECT pct, grade, errs, note FROM sessions WHERE id = ?', [$x['session_id']]) : null, 'waited' => max(0, now() - (int) $x['requested']),
        'student' => (string) val('SELECT name FROM users WHERE id = ?', [$x['student_id']]), 'teacher' => (string) val('SELECT name FROM users WHERE id = ?', [$x['teacher_id']])];
}

function live_route(string $r): void {
    switch ($r) {
    case 'live.status': { // الطالب: هل شيخه متاح الآن؟
        $me = role('student');
        $h = $me['halaqa_id'] ? one('SELECT h.teacher_id, u.name FROM halaqat h LEFT JOIN users u ON u.id = h.teacher_id WHERE h.id = ?', [$me['halaqa_id']]) : null;
        $x = one("SELECT * FROM live_sessions WHERE student_id = ? AND status IN ('waiting', 'active') ORDER BY id DESC LIMIT 1", [$me['id']]);
        $pos = $x && $x['status'] === 'waiting' ? 1 + (int) val("SELECT COUNT(*) FROM live_sessions WHERE teacher_id = ? AND status = 'waiting' AND id < ?", [$x['teacher_id'], $x['id']]) : 0;
        out(['ok' => true, 'ready' => live_ready(), 'available' => $h && $h['teacher_id'] && live_teacher_on((int) $h['teacher_id']), 'teacher' => $h['name'] ?? '',
            'session' => $x ? live_public($x, $me) : null, 'position' => $pos]);
    }
    case 'live.request': {
        $me = role('student');
        if (!live_ready()) fail('التسميع المباشر غير مفعّل في المنصة بعد');
        $st = inst_status((int) $me['inst_id']); if (!$st['active']) fail('اشتراك المؤسسة غير فعّال: ' . $st['reason'], 402);
        $tid = $me['halaqa_id'] ? (int) val('SELECT teacher_id FROM halaqat WHERE id = ?', [$me['halaqa_id']]) : 0;
        if (!$tid) fail('لست في حلقة لها محفّظ');
        if (!live_teacher_on($tid)) fail('شيخك غير متاح للتسميع المباشر الآن');
        if (val("SELECT 1 FROM live_sessions WHERE student_id = ? AND status IN ('waiting', 'active')", [$me['id']])) fail('عندك طلب قائم بالفعل');
        $s = (int) arg('s'); $a1 = max(1, (int) arg('a1', 1)); $a2 = max($a1, (int) arg('a2', $a1));
        if ($s < 1 || $s > 114) fail('حدّد السورة');
        $aid = (int) arg('assignment_id', 0) ?: null;
        if ($aid && !val('SELECT 1 FROM assignments WHERE id = ? AND inst_id = ? AND (student_id = ? OR (student_id IS NULL AND halaqa_id = ?))', [$aid, $me['inst_id'], $me['id'], (int) $me['halaqa_id']])) $aid = null;
        $id = ins('live_sessions', ['inst_id' => $me['inst_id'], 'teacher_id' => $tid, 'student_id' => $me['id'], 'status' => 'waiting', 'riwaya' => substr((string) arg('riwaya', 'hafs'), 0, 12),
            's' => $s, 'a1' => $a1, 'a2' => $a2, 'assignment_id' => $aid, 'marks' => '[]', 'requested' => now(), 'ping_s' => now()]);
        out(['ok' => true, 'id' => $id]);
    }
    case 'live.cancel': {
        $me = me(); $x = live_get((int) arg('id'), $me);
        if ($x['status'] === 'waiting') upd('live_sessions', ['status' => 'cancel', 'ended' => now()], 'id = ?', [$x['id']]);
        out(['ok' => true]);
    }
    case 'live.toggle': { // المحفّظ: متاح أو غير متاح
        $me = role('teacher');
        set_setting("live_on:{$me['id']}", arg('on') ? (string) now() : '0');
        out(['ok' => true, 'on' => (bool) arg('on')]);
    }
    case 'live.queue': {
        $me = role('teacher');
        $on = (int) setting("live_on:{$me['id']}", '0') > 0;
        if ($on && !is_imp()) set_setting("live_on:{$me['id']}", (string) now());
        // طلبات قديمة لم يعد صاحبها موجودًا
        q("UPDATE live_sessions SET status = 'cancel', ended = ? WHERE teacher_id = ? AND status = 'waiting' AND ping_s < ?", [now(), $me['id'], now() - 90]);
        $w = all("SELECT * FROM live_sessions WHERE teacher_id = ? AND status IN ('waiting', 'active') ORDER BY status = 'active' DESC, id", [$me['id']]);
        out(['ok' => true, 'ready' => live_ready(), 'on' => $on, 'items' => array_map(fn($x) => live_public($x, $me), $w),
            'today' => (int) val("SELECT COUNT(*) FROM live_sessions WHERE teacher_id = ? AND status = 'ended' AND ended > ?", [$me['id'], strtotime('today')])]);
    }
    case 'live.accept': {
        $me = role('teacher'); $x = live_get((int) arg('id'), $me);
        if ((int) $x['teacher_id'] !== (int) $me['id'] || $x['status'] !== 'waiting') fail('الطلب لم يعد قائمًا');
        if (val("SELECT 1 FROM live_sessions WHERE teacher_id = ? AND status = 'active'", [$me['id']])) fail('أنهِ الجلسة الحالية أولًا');
        upd('live_sessions', ['status' => 'active', 'channel' => 'tl' . $x['id'] . '_' . strtolower(rand_code(10)), 'started' => now(), 'ping_t' => now()], 'id = ?', [$x['id']]);
        out(['ok' => true]);
    }
    case 'live.join': { // رمز الدخول للقناة الصوتية، صالح ساعتين
        $me = me(); $x = live_get((int) arg('id'), $me);
        if ($x['status'] !== 'active') fail('الجلسة لم تبدأ أو انتهت');
        if (!live_ready()) fail('التسميع المباشر غير مفعّل في المنصة');
        $uid = (int) $me['id'];
        out(['ok' => true, 'app_id' => setting('agora_app_id'), 'channel' => $x['channel'], 'uid' => $uid,
            'token' => AgoraToken::rtc(setting('agora_app_id'), setting('agora_cert'), (string) $x['channel'], (string) $uid, true, 7200)]);
    }
    case 'live.poll': {
        $me = me(); $x = live_get((int) arg('id'), $me);
        $col = (int) $x['teacher_id'] === (int) $me['id'] ? 'ping_t' : 'ping_s';
        if (!is_imp()) upd('live_sessions', [$col => now()], 'id = ?', [$x['id']]);
        out(['ok' => true, 'session' => live_public(one('SELECT * FROM live_sessions WHERE id = ?', [$x['id']]), $me)]);
    }
    case 'live.mark': { // المحفّظ يعلّم خطأً على كلمة، أو يحذف علامة
        $me = role('teacher'); $x = live_get((int) arg('id'), $me);
        if ($x['status'] !== 'active') fail('الجلسة ليست جارية');
        $marks = json_decode((string) ($x['marks'] ?: '[]'), true) ?: [];
        if (arg('remove') !== null) array_splice($marks, (int) arg('remove'), 1);
        else {
            $k = (string) arg('k', 'إبدال'); if (!in_array($k, ['إبدال', 'نقص', 'زيادة', 'تردد', 'تنبيه'], true)) $k = 'إبدال';
            $marks[] = ['k' => $k, 'a' => (int) arg('a'), 'w' => mb_substr((string) arg('w', ''), 0, 60), 'i' => (int) arg('i', -1), 't' => now()];
            $marks = array_slice($marks, -200);
        }
        upd('live_sessions', ['marks' => json_encode($marks, JSON_UNESCAPED_UNICODE)], 'id = ?', [$x['id']]);
        out(['ok' => true, 'marks' => $marks]);
    }
    case 'live.hint': { // تلقين أو تنبيه نصي يظهر للطالب
        $me = role('teacher'); $x = live_get((int) arg('id'), $me);
        upd('live_sessions', ['hint' => mb_substr(trim((string) arg('text', '')), 0, 250), 'hint_seq' => (int) $x['hint_seq'] + 1], 'id = ?', [$x['id']]);
        out(['ok' => true]);
    }
    case 'live.end': { // المحفّظ ينهي الجلسة فيُسجَّل تسميعًا كاملًا
        $me = role('teacher'); $x = live_get((int) arg('id'), $me);
        if ($x['status'] !== 'active') fail('الجلسة ليست جارية');
        $marks = json_decode((string) ($x['marks'] ?: '[]'), true) ?: [];
        $errs = count(array_filter($marks, fn($m) => ($m['k'] ?? '') !== 'تنبيه' && ($m['k'] ?? '') !== 'تردد'));
        $a2done = max((int) $x['a1'], min((int) $x['a2'], (int) arg('a2', $x['a2'])));
        $words = live_words((string) $x['riwaya'], (int) $x['s'], (int) $x['a1'], $a2done);
        $pct = arg('pct') !== null && arg('pct') !== '' ? max(0, min(100, (int) arg('pct'))) : ($words ? max(0, (int) round(100 * (1 - $errs / $words))) : 100);
        $log = array_map(fn($m) => ['k' => $m['k'], 'h' => ($m['w'] !== '' ? 'علّمها الشيخ: <span class="w">' . htmlspecialchars((string) $m['w'], ENT_QUOTES) . '</span> — ' : '') . 'الآية ' . (int) $m['a'],
            'cls' => in_array($m['k'], ['تنبيه', 'تردد', 'زيادة'], true) ? 'warn' : '', 'a' => (int) $m['a']], $marks);
        $note = mb_substr(trim((string) arg('note', '')), 0, 1000);
        $stu = one('SELECT * FROM users WHERE id = ?', [$x['student_id']]);
        $sid = ins('sessions', ['student_id' => $x['student_id'], 'inst_id' => $x['inst_id'], 't' => now(), 'riwaya' => $x['riwaya'], 's' => $x['s'], 'a1' => $x['a1'], 'a2' => $a2done, 'mode' => 'live',
            'pct' => $pct, 'grade' => grade_of($pct), 'errs' => $errs, 'words' => $words, 'dur' => max(0, now() - (int) $x['started']), 'log' => json_encode($log, JSON_UNESCAPED_UNICODE),
            'assignment_id' => $x['assignment_id'], 'note' => $note ?: null, 'client_id' => 'live' . $x['id'], 'created' => now()]);
        upd('live_sessions', ['status' => 'ended', 'ended' => now(), 'session_id' => $sid], 'id = ?', [$x['id']]);
        $done = false;
        if ($x['assignment_id'] && ($a = one('SELECT * FROM assignments WHERE id = ?', [$x['assignment_id']])) && (int) $a['s'] === (int) $x['s'] && (int) $x['a1'] <= (int) $a['a1'] && $a2done >= (int) $a['a2']
            && (string) ($a['riwaya'] ?: 'hafs') === (string) $x['riwaya'] && $pct >= (int) $a['pass_pct'] && !val('SELECT 1 FROM assignment_done WHERE assignment_id = ? AND student_id = ?', [$a['id'], $x['student_id']])) {
            ins('assignment_done', ['assignment_id' => $a['id'], 'student_id' => $x['student_id'], 'pct' => $pct, 't' => now()]); $done = true;
        }
        $msg = 'تسميع مباشر مع ' . $me['name'] . ': ' . sname((int) $x['s']) . " {$x['a1']}–{$a2done} — " . grade_of($pct) . " ({$pct}٪)" . ($done ? '، وأُنجز الورد' : '');
        notify((int) $x['student_id'], $msg);
        foreach (all('SELECT parent_id FROM parent_links WHERE student_id = ?', [$x['student_id']]) as $p) notify((int) $p['parent_id'], ($stu['name'] ?? '') . ' — ' . $msg);
        out(['ok' => true, 'session_id' => $sid, 'pct' => $pct, 'grade' => grade_of($pct), 'done' => $done]);
    }
    }
}
