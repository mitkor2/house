<?php
namespace HC\server\auth\session;
use HC\{AppError, Redirect};
use function HC\{cfg, db, forbidden, hash_token, new_token, now, req, set_cookie};

const TTL = '+14 days';
const PENDING_TTL = '+10 minutes';
function secure(): bool { return str_starts_with(cfg()['app_url'], 'https://'); }
function cookieName(): string { return secure() ? '__Host-hc_session' : 'hc_session'; }

function createSession(string $userId, bool $mfaPassed): string {
  $token = new_token();
  $expiresAt = now()->modify($mfaPassed ? TTL : PENDING_TTL);
  db()->insert('sessions', ['tokenHash' => hash_token($token), 'userId' => $userId, 'mfaPassed' => $mfaPassed, 'expiresAt' => $expiresAt]);
  set_cookie(cookieName(), $token, $expiresAt, secure());
  return $token;
}
/** The session row with 'user' (all columns, never to be sent out) and 'roles'. */
function load(): ?array {
  $token = req()->cookies[cookieName()] ?? null;
  if (!is_string($token) || $token === '') return null;
  $s = db()->one('sessions', 'token_hash = ?', [hash_token($token)]);
  if (!$s || $s['expiresAt'] <= now()) return null;
  $s['user'] = db()->get('users', $s['userId']);
  if (!$s['user']['active']) return null;
  $s['roles'] = array_column(db()->select('roles', 'user_id = ?', [$s['userId']], ['role'], 'ORDER BY role'), 'role');
  return $s;
}
/** Password accepted, second factor still missing. */
function pendingSession(): ?array { $s = load(); return $s && !$s['mfaPassed'] ? $s : null; }
function destroySession(): void {
  $token = req()->cookies[cookieName()] ?? null;
  if (is_string($token)) db()->delete('sessions', 'token_hash = ?', [hash_token($token)]);
  set_cookie(cookieName(), '', null, secure());
}
/** {id, name, email, roles, mustChangePassword} or null. */
function currentUser(): ?array {
  $s = load();
  if (!$s || !$s['mfaPassed']) return null;
  // An admin who has not enrolled a second factor holds no rights yet.
  if (in_array('admin', $s['roles'], true) && !$s['user']['totpEnabledAt']) return null;
  return ['id' => $s['user']['id'], 'name' => $s['user']['name'], 'email' => $s['user']['email'], 'roles' => $s['roles'], 'mustChangePassword' => $s['user']['mustChangePassword']];
}
function hasAny(array $u, array $roles): bool { return in_array('admin', $u['roles'], true) || array_intersect($roles, $u['roles']) !== []; }
/** For pages: redirects to login. Admin always passes; no roles means "any signed-in user". */
function requirePage(string ...$roles): array {
  $u = currentUser();
  if (!$u) throw new Redirect('/login');
  if ($u['mustChangePassword']) throw new Redirect('/password');
  if ($roles && !hasAny($u, $roles)) throw new Redirect('/home');
  return $u;
}
/** For actions and routes: throws AppError. */
function requireUser(string ...$roles): array {
  $u = currentUser();
  if (!$u) throw new AppError(401, 'Влезте отново в профила си.', 'unauthenticated');
  if ($u['mustChangePassword']) throw forbidden('Първо сменете временната парола.');
  if ($roles && !hasAny($u, $roles)) throw forbidden();
  return $u;
}
