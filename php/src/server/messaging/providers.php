<?php
namespace HC\server\messaging\providers;
use PHPMailer\PHPMailer\{PHPMailer, SMTP};
use function HC\{cfg, js_trim, ms, now, uuid};

/** What is kept in message_log.error. Provider texts may quote the address, so only a code is passed on. */
final class SendFailed extends \RuntimeException {}

/** Writes the message to mail_dir instead of sending it. */
function drop(string $kind, array $data): void {
  $dir = cfg()['mail_dir'];
  if ($dir === '') throw new SendFailed('EDIR');
  if (!is_dir($dir)) @mkdir($dir, 0700, true);
  $json = json_encode($data, JSON_THROW_ON_ERROR | JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  if (@file_put_contents("$dir/" . ms(now()) . "-$kind-" . uuid() . '.json', $json) === false) throw new SendFailed('EDIR');
}
/** @param array $m {to, subject, text, html?, ics?: {method, content}} */
function sendMail(array $m): void {
  $c = cfg();
  if ($c['mail_driver'] !== 'smtp') { drop('mail', array_filter($m, fn($v) => $v !== null)); return; }
  $p = new PHPMailer(true);
  try {
    $p->isSMTP();
    $p->SMTPDebug = SMTP::DEBUG_OFF;
    $p->CharSet = PHPMailer::CHARSET_UTF8;
    $p->Encoding = PHPMailer::ENCODING_BASE64;
    [$p->Host, $p->Port, $p->Timeout] = [$c['smtp_host'], $c['smtp_port'], 20];
    $p->XMailer = ' ';
    // A provider with a login is always reached over TLS; only a local mailbox works without one.
    $p->SMTPSecure = $c['smtp_port'] === 465 ? PHPMailer::ENCRYPTION_SMTPS : ($c['smtp_user'] !== '' ? PHPMailer::ENCRYPTION_STARTTLS : '');
    if ($p->SMTPAuth = $c['smtp_user'] !== '') [$p->Username, $p->Password] = [$c['smtp_user'], $c['smtp_password']];
    [$address, $name] = mailFrom();
    $p->setFrom($address, $name);
    $p->addAddress($m['to']);
    $p->Subject = $m['subject'];
    if (isset($m['html'])) { $p->isHTML(true); $p->Body = $m['html']; $p->AltBody = $m['text']; } else $p->Body = $m['text'];
    if (isset($m['ics'])) {
      // Shown as an invitation by mail programs that know it, and as a file by the rest.
      $p->Ical = $m['ics']['content'];
      $p->addStringAttachment($m['ics']['content'], 'ogled.ics', PHPMailer::ENCODING_BASE64, 'application/ics');
    }
    $p->send();
  } catch (\Throwable) {
    $code = (string) ($p->getSMTPInstance()->getError()['smtp_code'] ?? '');
    throw new SendFailed('SMTP' . ($code !== '' ? " $code" : ''));
  } finally { $p->smtpClose(); }
}
/** The real provider is chosen before launch; add it here behind sms_driver. @param array $s {to, text} */
function sendSms(array $s): void { drop('sms', $s); }
/** 'House Check <a@b>' -> [a@b, House Check] */
function mailFrom(): array {
  $f = cfg()['mail_from'];
  return preg_match('/^(.*)<([^>]+)>/', $f, $m) ? [$m[2], js_trim(trim(js_trim($m[1]), '"'))] : [$f, ''];
}
