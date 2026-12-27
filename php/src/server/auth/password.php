<?php
namespace HC\server\auth\password;

function hashPassword(string $password): string { return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1]); }
/** A real hash of a random password nobody knows. It must be well formed: password_verify() answers a broken one at once. */
const NOBODY = '$argon2id$v=19$m=19456,t=2,p=1$YzFvWG16MEFGYno0RG4xYg$7CAdTTxTO52zuecULR4u/Fffw3Ru1mMdNkWSkbmuFdk';
/** Takes the same time for unknown users, so accounts cannot be enumerated. */
function verifyPassword(?string $stored, string $password): bool {
  $ok = password_verify($password, $stored ?? NOBODY);
  return $stored !== null && $ok;
}
