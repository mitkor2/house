<?php
namespace HC\server\pages\login;
use function HC\{db, decrypt};
use function HC\server\auth\totp\{encryptTotp, newTotpSecret, totpUri};

/** What the authenticator application needs. Call only for a pending session whose person has no second factor yet. @return array{secret:string,uri:string} */
function enrolment(string $userId): array {
  // Only the first render writes a secret; parallel renders then read the same one.
  db()->update('users', ['totpSecretEnc' => encryptTotp(newTotpSecret())], 'id = ? AND totp_secret_enc IS NULL', [$userId]);
  $u = db()->get('users', $userId, ['totpSecretEnc', 'email']);
  $secret = decrypt($u['totpSecretEnc']);
  return ['secret' => $secret, 'uri' => totpUri($secret, $u['email'])];
}
