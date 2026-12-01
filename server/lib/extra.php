<?php
/* تالين — إضافات 2.2.0: خطة الحفظ، وخريطة المصحف، والأخطاء المتكررة، والمتابعة، وتنبيه الاشتراك،
   واستيراد الطلاب من Excel، والأوسمة وتحدي الحلقات، والتقرير الشهري. */
declare(strict_types=1);

/* ---------------------------------------------------------------- المصحف: عدّ الآي (حفص) وفهرس عام من ١ إلى ٦٢٣٦ */
function mushaf(): array {
    static $m = null;
    if ($m === null) {
        $j = json_decode((string) @file_get_contents(dirname(__DIR__) . '/panel/meta.json'), true) ?: [];
        $counts = []; foreach (($j['surahs'] ?? []) as $x) $counts[(int) $x['n']] = (int) $x['ayahs'];
        $start = []; $g = 1; for ($s = 1; $s <= 114; $s++) { $start[$s] = $g; $g += $counts[$s] ?? 0; }
        $m = ['counts' => $counts, 'start' => $start, 'total' => $g - 1];
    }
    return $m;
}
function gidx(int $s, int $a): int { $m = mushaf(); return $m['start'][$s] + $a - 1; }
function g2sa(int $g): array {
    $m = mushaf(); $s = 114;
    for ($k = 1; $k <= 114; $k++) if ($m['start'][$k] > $g) { $s = $k - 1; break; }
    return [$s, $g - $m['start'][$s] + 1];
}
/* بدايات الأجزاء الثلاثين (رواية حفص) */
const JUZ = [[1, 1], [2, 142], [2, 253], [3, 93], [4, 24], [4, 148], [5, 82], [6, 111], [7, 88], [8, 41], [9, 93], [11, 6], [12, 53], [15, 1], [17, 1],
    [18, 75], [21, 1], [23, 1], [25, 21], [27, 56], [29, 46], [33, 31], [36, 28], [39, 32], [41, 47], [46, 1], [51, 31], [58, 1], [67, 1], [78, 1]];
function juz_ranges(): array {
    $r = []; $m = mushaf();
    foreach (JUZ as $i => [$s, $a]) { $from = gidx($s, $a); $to = isset(JUZ[$i + 1]) ? gidx(JUZ[$i + 1][0], JUZ[$i + 1][1]) - 1 : $m['total']; $r[] = [$from, $to]; }
    return $r;
}
function today(): string { return date('Y-m-d'); }

/* ---------------------------------------------------------------- خريطة المصحف لطالب: محفوظ (بالنسبة المطلوبة) أو يراجعه */
function student_map(int $sid, int $pass = 90): array {
    $st = []; // g => 2 محفوظ، 1 يراجعه
    foreach (all("SELECT s, a1, a2, pct FROM sessions WHERE student_id = ? AND riwaya = 'hafs' AND s BETWEEN 1 AND 114 AND a1 > 0", [$sid]) as $x) {
        $c = mushaf()['counts'][(int) $x['s']] ?? 0; $v = (int) $x['pct'] >= $pass ? 2 : 1;
        for ($a = max(1, (int) $x['a1']); $a <= min($c, (int) $x['a2']); $a++) { $g = gidx((int) $x['s'], $a); if (($st[$g] ?? 0) < $v) $st[$g] = $v; }
    }
    $sur = [];
    foreach ($st as $g => $v) { [$s] = g2sa($g); $sur[$s] ??= ['n' => $s, 'm' => 0, 'r' => 0]; $sur[$s][$v === 2 ? 'm' : 'r']++; }
    ksort($sur);
    foreach ($sur as &$x) { $x['total'] = mushaf()['counts'][$x['n']]; $x['name'] = sname($x['n']); }
    unset($x);
    $juz = [];
    foreach (juz_ranges() as $i => [$f, $t]) {
        $mm = 0; $rr = 0; for ($g = $f; $g <= $t; $g++) { $v = $st[$g] ?? 0; if ($v === 2) $mm++; elseif ($v === 1) $rr++; }
        $juz[] = ['n' => $i + 1, 'm' => $mm, 'r' => $rr, 'total' => $t - $f + 1];
    }
    $m = count(array_filter($st, fn($v) => $v === 2));
    return ['memorized' => $m, 'reviewing' => count($st) - $m, 'total' => mushaf()['total'], 'pct' => round(100 * $m / max(1, mushaf()['total']), 1), 'surahs' => array_values($sur), 'juz' => $juz];
}

/* ---------------------------------------------------------------- خطة الحفظ: تُولّد الورد التالي وحده في أيام الخطة، ولا تتراكم الأوراد */
function plan_text(int $from, int $to): string {
    [$s1, $a1] = g2sa($from); [$s2, $a2] = g2sa($to);
    return $s1 === $s2 ? sname($s1) . " {$a1}–{$a2}" : sname($s1) . " $a1 إلى " . sname($s2) . " $a2";
}
function plan_tick(array $p): void {
    if ((int) $p['active'] !== 1) return;
    $pid = (int) $p['id']; $sid = (int) $p['student_id'];
    // ورد سابق لم يُنجز: ننتظر
    if (val('SELECT 1 FROM assignments a WHERE a.plan_id = ? AND NOT EXISTS (SELECT 1 FROM assignment_done d WHERE d.assignment_id = a.id AND d.student_id = ?)', [$pid, $sid])) return;
    if ((int) $p['cur_g'] > (int) $p['to_g']) {
        upd('memo_plans', ['active' => 2], 'id = ?', [$pid]);
        notify((int) $p['teacher_id'], 'أتمّ ' . (string) val('SELECT name FROM users WHERE id = ?', [$sid]) . ' خطة «' . ($p['name'] ?: plan_text((int) $p['from_g'], (int) $p['to_g'])) . '» كاملة');
        notify($sid, 'ما شاء الله! أتممت خطة الحفظ «' . ($p['name'] ?: plan_text((int) $p['from_g'], (int) $p['to_g'])) . '»');
        return;
    }
    if ($p['last_day'] === today()) return;
    if (!in_array(date('w'), explode(',', (string) $p['days']), true)) return;
    $from = (int) $p['cur_g']; $to = min((int) $p['to_g'], $from + max(1, (int) $p['per_day']) - 1);
    $due = strtotime('tomorrow') - 1;
    for ($g = $from; $g <= $to;) {
        [$s, $a] = g2sa($g); $endS = min($to, gidx($s, mushaf()['counts'][$s]));
        ins('assignments', ['inst_id' => $p['inst_id'], 'halaqa_id' => null, 'student_id' => $sid, 'teacher_id' => $p['teacher_id'], 'kind' => $p['kind'], 'riwaya' => $p['riwaya'],
            's' => $s, 'a1' => $a, 'a2' => $a + ($endS - $g), 'due' => $due, 'pass_pct' => (int) $p['pass_pct'], 'note' => 'من خطة: ' . ($p['name'] ?: plan_text((int) $p['from_g'], (int) $p['to_g'])), 'created' => now(), 'plan_id' => $pid]);
        $g = $endS + 1;
    }
    upd('memo_plans', ['cur_g' => $to + 1, 'last_day' => today()], 'id = ?', [$pid]);
    notify($sid, 'ورد اليوم من خطتك: ' . plan_text($from, $to));
}
function plans_tick_student(int $sid): void { foreach (all('SELECT * FROM memo_plans WHERE student_id = ? AND active = 1', [$sid]) as $p) plan_tick($p); }
function plan_row(array $p): array {
    $tot = max(1, (int) $p['to_g'] - (int) $p['from_g'] + 1); $done = max(0, min($tot, (int) $p['cur_g'] - (int) $p['from_g']));
    $pending = (int) val('SELECT COUNT(*) FROM assignments a WHERE a.plan_id = ? AND NOT EXISTS (SELECT 1 FROM assignment_done d WHERE d.assignment_id = a.id AND d.student_id = ?)', [$p['id'], $p['student_id']]);
    $left = $tot - $done; $perWeek = max(1, count(explode(',', (string) $p['days']))) * max(1, (int) $p['per_day']);
    return ['id' => (int) $p['id'], 'student_id' => (int) $p['student_id'], 'student' => $p['student'] ?? '', 'name' => $p['name'], 'kind' => $p['kind'], 'riwaya' => $p['riwaya'],
        'range' => plan_text((int) $p['from_g'], (int) $p['to_g']), 'per_day' => (int) $p['per_day'], 'days' => $p['days'], 'pass_pct' => (int) $p['pass_pct'], 'active' => (int) $p['active'],
        'pct' => (int) floor(100 * $done / $tot), 'done_ayat' => $done, 'total_ayat' => $tot, 'pending' => $pending,
        'next' => (int) $p['cur_g'] <= (int) $p['to_g'] ? plan_text((int) $p['cur_g'], min((int) $p['to_g'], (int) $p['cur_g'] + (int) $p['per_day'] - 1)) : '',
        'weeks_left' => (int) ceil($left / $perWeek)];
}

/* ---------------------------------------------------------------- الأخطاء المتكررة في مجموعة طلاب */
function mistakes_of(array $sids, int $since, int $until = PHP_INT_MAX): array {
    if (!$sids) return [];
    $rows = all('SELECT student_id, s, log FROM sessions WHERE t >= ? AND t < ? AND student_id IN (' . implode(',', array_map('intval', $sids)) . ')', [$since, min($until, 4102444800)]);
    $agg = [];
    foreach ($rows as $r) {
        foreach ((array) json_decode((string) $r['log'], true) as $l) {
            if (!is_array($l) || empty($l['a']) || in_array($l['k'] ?? '', ['بدأتَ من'], true)) continue;
            $word = preg_match('/<span class="w">([^<]*)<\/span>/u', (string) ($l['h'] ?? ''), $m) ? html_entity_decode($m[1]) : '';
            $key = $r['s'] . '|' . $l['a'] . '|' . ($l['k'] ?? '');
            $agg[$key] ??= ['s' => (int) $r['s'], 'a' => (int) $l['a'], 'k' => (string) ($l['k'] ?? ''), 'n' => 0, 'students' => [], 'words' => []];
            $agg[$key]['n']++; $agg[$key]['students'][(int) $r['student_id']] = 1; if ($word !== '') $agg[$key]['words'][$word] = ($agg[$key]['words'][$word] ?? 0) + 1;
        }
    }
    usort($agg, fn($x, $y) => [count($y['students']), $y['n']] <=> [count($x['students']), $x['n']]);
    return array_map(function ($x) { arsort($x['words']); return ['s' => $x['s'], 'surah' => sname($x['s']), 'a' => $x['a'], 'k' => $x['k'], 'n' => $x['n'], 'students' => count($x['students']), 'words' => array_slice(array_keys($x['words']), 0, 3)]; }, array_slice($agg, 0, 25));
}

/* ---------------------------------------------------------------- تنبيه قرب انتهاء الاشتراك (مرة واحدة لكل موعد انتهاء) */
function check_expiry(int $iid): void {
    $st = inst_status($iid); if (empty($st['expires'])) return;
    $lvl = !$st['active'] ? 'x' : ($st['days_left'] <= 7 ? 'w' : ''); if ($lvl === '') return;
    $k = "expwarn:$iid"; $mark = $lvl . $st['expires'];
    if (setting($k) === $mark) return;
    set_setting($k, $mark);
    $name = (string) val('SELECT name FROM institutions WHERE id = ?', [$iid]);
    $msg = $lvl === 'x' ? 'انتهى اشتراك المؤسسة. جدّده من «الاشتراك» حتى يصل تسميع الطلاب إلى محفّظيهم.' : "اشتراك المؤسسة ينتهي بعد {$st['days_left']} أيام. جدّده من «الاشتراك» قبل أن يتوقف رفع التسميع.";
    foreach (all("SELECT id FROM users WHERE inst_id = ? AND role = 'admin' AND active = 1", [$iid]) as $a) notify((int) $a['id'], $msg);
    foreach (all("SELECT id FROM users WHERE role = 'owner'") as $o) notify((int) $o['id'], ($lvl === 'x' ? 'انتهى اشتراك ' : "ينتهي اشتراك ") . "«{$name}»" . ($lvl === 'x' ? '' : " بعد {$st['days_left']} أيام"));
}

/* ---------------------------------------------------------------- الأوسمة */
function student_badges(int $sid): array {
    $tot = one('SELECT COUNT(*) n, COALESCE(SUM(words),0) w, SUM(CASE WHEN pct = 100 THEN 1 ELSE 0 END) p FROM sessions WHERE student_id = ?', [$sid]);
    $days = array_unique(array_map(fn($t) => date('Y-m-d', (int) $t), array_column(all('SELECT t FROM sessions WHERE student_id = ? ORDER BY t', [$sid]), 't')));
    sort($days); $best = 0; $run = 0; $prev = null;
    foreach ($days as $d) { $run = ($prev && date('Y-m-d', strtotime("$prev +1 day")) === $d) ? $run + 1 : 1; $best = max($best, $run); $prev = $d; }
    $done = (int) val('SELECT COUNT(*) FROM assignment_done WHERE student_id = ?', [$sid]);
    $map = student_map($sid); $full = count(array_filter($map['surahs'], fn($x) => $x['m'] >= $x['total']));
    $amma = $map['juz'][29]; $ammaDone = $amma['m'] >= $amma['total'];
    $B = [
        ['first', 'البداية المباركة', 'أول تسميع', (int) $tot['n'], 1],
        ['streak3', 'ثابت', 'تسميع ٣ أيام متتالية', $best, 3], ['streak7', 'أسبوع كامل', 'تسميع ٧ أيام متتالية', $best, 7], ['streak30', 'شهر كامل', 'تسميع ٣٠ يومًا متتالية', $best, 30],
        ['words1k', 'ألف كلمة', 'تسميع ألف كلمة', (int) $tot['w'], 1000], ['words10k', 'عشرة آلاف كلمة', 'تسميع عشرة آلاف كلمة', (int) $tot['w'], 10000],
        ['perfect10', 'بلا خطأ', '١٠ تسميعات بنسبة ١٠٠٪', (int) $tot['p'], 10],
        ['wird10', 'مواظب', 'إنجاز ١٠ أوراد', $done, 10], ['wird50', 'همّة عالية', 'إنجاز ٥٠ وردًا', $done, 50],
        ['surah1', 'أتقن سورة', 'إتقان سورة كاملة', $full, 1], ['surah10', 'عشر سور', 'إتقان ١٠ سور كاملة', $full, 10],
        ['amma', 'جزء عمّ', 'إتقان جزء عمّ كاملًا', $ammaDone ? 1 : 0, 1],
    ];
    return array_map(fn($b) => ['key' => $b[0], 'title' => $b[1], 'desc' => $b[2], 'got' => $b[3] >= $b[4], 'have' => min($b[3], $b[4]), 'need' => $b[4]], $B);
}

/* ---------------------------------------------------------------- تحدي الحلقات الأسبوعي: متوسط نقاط الطالب في كل حلقة (عادل بين الكبيرة والصغيرة) */
function halaqat_challenge(int $iid): array {
    $since = strtotime('last saturday', strtotime('tomorrow')); // الأسبوع يبدأ السبت
    $rows = all("SELECT h.id, h.name, u.name teacher,
        (SELECT COUNT(*) FROM users s WHERE s.halaqa_id = h.id AND s.role = 'student' AND s.active = 1) students,
        (SELECT COALESCE(SUM(x.words * x.pct) / 100, 0) FROM sessions x JOIN users s ON s.id = x.student_id WHERE s.halaqa_id = h.id AND x.t >= ?) pts,
        (SELECT COUNT(*) FROM sessions x JOIN users s ON s.id = x.student_id WHERE s.halaqa_id = h.id AND x.t >= ?) n
        FROM halaqat h LEFT JOIN users u ON u.id = h.teacher_id WHERE h.inst_id = ?", [$since, $since, $iid]);
    foreach ($rows as &$r) { $r['id'] = (int) $r['id']; $r['students'] = (int) $r['students']; $r['n'] = (int) $r['n']; $r['pts'] = (int) $r['pts']; $r['avg'] = $r['students'] ? (int) round($r['pts'] / $r['students']) : 0; }
    unset($r);
    usort($rows, fn($a, $b) => $b['avg'] <=> $a['avg'] ?: $b['n'] <=> $a['n']);
    foreach ($rows as $i => &$r) $r['rank'] = $i + 1;
    unset($r);
    return ['since' => $since, 'halaqat' => $rows];
}

/* ---------------------------------------------------------------- قراءة ملف الطلاب: Excel (xlsx) أو CSV */
function read_sheet(string $path, string $name): array {
    $rows = [];
    if (preg_match('/\.xlsx$/i', $name)) {
        if (!class_exists('ZipArchive')) fail('الاستضافة لا تدعم قراءة ملفات Excel. احفظ الملف بصيغة CSV وارفعه.');
        $z = new ZipArchive(); if ($z->open($path) !== true) fail('ملف Excel غير سليم');
        $ss = [];
        if (($x = $z->getFromName('xl/sharedStrings.xml')) !== false) {
            $d = @simplexml_load_string($x); if ($d) foreach ($d->si as $si) { $t = ''; if (isset($si->t)) $t = (string) $si->t; else foreach ($si->r as $r) $t .= (string) $r->t; $ss[] = $t; }
        }
        // أول ورقة في الملف
        $sheet = 'xl/worksheets/sheet1.xml';
        $wb = @simplexml_load_string((string) $z->getFromName('xl/workbook.xml')); $rels = @simplexml_load_string((string) $z->getFromName('xl/_rels/workbook.xml.rels'));
        if ($wb && $rels && isset($wb->sheets->sheet[0])) {
            $rid = (string) $wb->sheets->sheet[0]->attributes('http://schemas.openxmlformats.org/officeDocument/2006/relationships')['id'];
            foreach ($rels->Relationship as $rel) if ((string) $rel['Id'] === $rid) { $t = ltrim((string) $rel['Target'], '/'); $sheet = str_starts_with($t, 'xl/') ? $t : 'xl/' . $t; }
        }
        $sx = @simplexml_load_string((string) $z->getFromName($sheet)); $z->close();
        if (!$sx) fail('لم أجد ورقة بيانات في ملف Excel');
        foreach ($sx->sheetData->row as $row) {
            $r = [];
            foreach ($row->c as $c) {
                $col = 0; foreach (str_split(preg_replace('/\d+/', '', (string) $c['r'])) as $ch) $col = $col * 26 + (ord($ch) - 64);
                $t = (string) $c['t'];
                $v = $t === 's' ? ($ss[(int) $c->v] ?? '') : ($t === 'inlineStr' ? (string) $c->is->t : (string) $c->v);
                $r[$col - 1] = trim($v);
            }
            if ($r) { $max = max(array_keys($r)); $line = []; for ($i = 0; $i <= $max; $i++) $line[] = $r[$i] ?? ''; $rows[] = $line; }
        }
    } else {
        $txt = (string) file_get_contents($path);
        if (str_starts_with($txt, "\xEF\xBB\xBF")) $txt = substr($txt, 3);
        elseif (!mb_check_encoding($txt, 'UTF-8')) $txt = mb_convert_encoding($txt, 'UTF-8', 'Windows-1256');
        $first = strtok($txt, "\n"); $del = substr_count($first, ';') > substr_count($first, ',') ? ';' : (substr_count($first, "\t") > substr_count($first, ',') ? "\t" : ',');
        foreach (preg_split('/\r\n|\n|\r/', $txt) as $ln) if (trim($ln) !== '') $rows[] = array_map('trim', str_getcsv($ln, $del, '"', '\\'));
    }
    return $rows;
}
function parse_students(array $rows): array {
    if (!$rows) return [];
    $map = ['name' => 0, 'phone' => 1, 'parent' => 2, 'parent_phone' => 3];
    $h = array_map(fn($x) => preg_replace('/\s+/u', ' ', mb_strtolower((string) $x)), $rows[0]);
    $isHead = false;
    foreach ($h as $i => $x) {
        if ($x === '') continue;
        if (str_contains($x, 'ولي') || str_contains($x, 'parent')) { $isHead = true; if (str_contains($x, 'هاتف') || str_contains($x, 'رقم') || str_contains($x, 'phone') || str_contains($x, 'تليفون') || str_contains($x, 'موبايل')) $map['parent_phone'] = $i; else $map['parent'] = $i; }
        elseif (str_contains($x, 'هاتف') || str_contains($x, 'رقم') || str_contains($x, 'phone') || str_contains($x, 'تليفون') || str_contains($x, 'موبايل')) { $isHead = true; $map['phone'] = $i; }
        elseif (str_contains($x, 'اسم') || str_contains($x, 'name') || str_contains($x, 'الطالب')) { $isHead = true; $map['name'] = $i; }
    }
    if ($isHead) array_shift($rows);
    $out = [];
    foreach ($rows as $r) {
        $g = fn($k) => trim((string) ($r[$map[$k]] ?? ''));
        $name = $g('name'); if ($name === '') continue;
        $out[] = ['name' => mb_substr($name, 0, 190), 'phone' => $g('phone'), 'parent' => mb_substr($g('parent'), 0, 190), 'parent_phone' => $g('parent_phone')];
        if (count($out) >= 500) break;
    }
    return $out;
}
