<?php
namespace HC\server\messaging\layout;
use function HC\{origin_of, own_origins, site_link};

function escapeHtml(string $s): string { return preg_replace_callback('/[&<>"\']/', fn($c) => '&#' . ord($c[0]) . ';', $s); }
/** Only our own addresses become links: text typed by a visitor must not turn into a clickable URL. */
function own(string $url): bool { return filter_var($url, FILTER_VALIDATE_URL) !== false && !preg_match('/[\\\\@]/', $url) && in_array(strtolower(origin_of($url)), own_origins(), true); }
function line(string $raw): string {
  if (preg_match('/^(.{2,60}?):\s*(https?:\/\/\S+)$/Du', $raw, $b) && own($b[2]))
    return '<a href="' . escapeHtml($b[2]) . '" style="display:inline-block;background:#0B2239;color:#ffffff;text-decoration:none;font-weight:600;padding:14px 24px;border-radius:6px">' . escapeHtml($b[1]) . '</a>';
  return implode('', array_map(fn($p) => preg_match('/^https?:\/\//', $p) && own($p) ? '<a href="' . escapeHtml($p) . '" style="color:#80592F">' . escapeHtml($p) . '</a>' : escapeHtml($p), preg_split('/(https?:\/\/\S+)/u', $raw, -1, PREG_SPLIT_DELIM_CAPTURE)));
}
/** Branded layout around the plain text. Everything is escaped; the text itself carries no markup. */
function emailHtml(string $subject, string $text): string {
  $paragraphs = implode("\n", array_map(fn($p) => '<p style="margin:0 0 18px">' . implode('<br>', array_map(line(...), explode("\n", $p))) . '</p>', preg_split('/\n{2,}/', $text)));
  [$title, $logo] = [escapeHtml($subject), escapeHtml(site_link('/brand/logo.png'))];
  return <<<HTML
<!doctype html>
<html lang="bg"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>$title</title></head>
<body style="margin:0;padding:0;background:#FAF7F3">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FAF7F3"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #DCD5CC;border-top:4px solid #A97C50">
<tr><td style="padding:28px 28px 8px"><img src="$logo" alt="House Check" width="97" height="40" style="display:block;height:40px;width:97px;border:0;font:700 22px Arial,sans-serif;color:#0B2239"></td></tr>
<tr><td style="padding:16px 28px 12px;font-family:Manrope,Arial,sans-serif;font-size:16px;line-height:1.55;color:#3B4A5A">
$paragraphs
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #DCD5CC;font-family:Manrope,Arial,sans-serif;font-size:13px;line-height:1.5;color:#80592F">House Check. Независим технически оглед на жилище преди покупка.<br>housecheck.bg</td></tr>
</table></td></tr></table>
</body></html>
HTML;
}
