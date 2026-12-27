<?php
namespace HC\server\auth\password;

function hashPassword(string $password): string { return password_hash($password, PASSWORD_ARGON2ID, ['memory_cost' => 19456, 'time_cost' => 2, 'threads' => 1]); }
/** Takes the same time for unknown users, so accounts cannot be enumerated. */
function verifyPassword(?string $stored, string $password): bool {
  $ok = password_verify($password, $stored ?? '$argon2id$v=19$m=19456,t=2,p=1$c29tZXNhbHRzb21lc2FsdA$Xy0r0y3u0Zz0k3k7Wm1y7Q0Yy8m9l0b3bq5c0m1n2o3');
  return $stored !== null && $ok;
}
