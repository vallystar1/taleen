<?php
/* تالين — إصدار رموز Agora (AccessToken2، الإصدار 007) لغرف التسميع المباشر.
   مأخوذ باختصار من أدوات Agora الرسمية (AgoraIO/Tools، رخصة MIT، © 2023 Agora Community)،
   وفيه خدمة RTC فقط. السر (App Certificate) يبقى على الخادم ولا يصل للتطبيق أو المتصفح. */
declare(strict_types=1);

final class AgoraToken {
    const PRIV_JOIN = 1, PRIV_AUDIO = 2, PRIV_VIDEO = 3, PRIV_DATA = 4;

    private static function u16(int $x): string { return pack('v', $x); }
    private static function u32(int $x): string { return pack('V', $x); }
    private static function str(string $s): string { return self::u16(strlen($s)) . $s; }
    private static function map32(array $m): string {
        ksort($m); $kv = '';
        foreach ($m as $k => $v) $kv .= self::u16((int) $k) . self::u32((int) $v);
        return self::u16(count($m)) . $kv;
    }
    public static function valid(string $hex): bool { return strlen($hex) === 32 && ctype_xdigit($hex); }

    /* رمز للانضمام إلى قناة صوتية: $publish يسمح بإرسال الصوت (وبالفيديو والبيانات كما في Agora) */
    public static function rtc(string $appId, string $cert, string $channel, string $uid, bool $publish, int $expire, ?int $issueTs = null, ?int $salt = null): string {
        if (!self::valid($appId) || !self::valid($cert)) return '';
        $issueTs ??= time(); $salt ??= random_int(1, 99999999);
        $priv = [self::PRIV_JOIN => $expire];
        if ($publish) $priv += [self::PRIV_AUDIO => $expire, self::PRIV_VIDEO => $expire, self::PRIV_DATA => $expire];
        $service = self::u16(1) . self::map32($priv) . self::str($channel) . self::str($uid); // 1 = RTC
        $data = self::str($appId) . self::u32($issueTs) . self::u32($expire) . self::u32($salt) . self::u16(1) . $service;
        $signing = hash_hmac('sha256', hash_hmac('sha256', $cert, self::u32($issueTs), true), self::u32($salt), true);
        $sig = hash_hmac('sha256', $data, $signing, true);
        return '007' . base64_encode(zlib_encode(self::str($sig) . $data, ZLIB_ENCODING_DEFLATE));
    }
}
