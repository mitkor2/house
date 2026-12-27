<?php
namespace HC\server\config\people;
use HC\{AppError, V};
use function HC\{db, locked, not_found, violates};
use function HC\domain\phone\normalizePhone;
use function HC\server\audit\audit;
use function HC\server\auth\password\hashPassword;
use function HC\domain\workflow\fullRoles;
use function HC\server\config\common\{changedFields, emailField};

function personSchema(): V {
  return V::obj([
    'name' => V::str()->trim()->min(2, 'Напишете име.')->max(120),
    'email' => emailField('Проверете имейла.')->lower()->max(200),
    'phone' => V::str()->trim()->max(40)->refine(fn($s) => $s === '' || normalizePhone($s) !== null, 'Проверете телефона.')->map(fn($s) => $s === '' ? null : normalizePhone($s)),
    'roles' => V::arr(V::enum(['admin', 'engineer', 'reviewer']))->min(1, 'Изберете роля.')->map(fn($r) => fullRoles($r)),
    /** INTERNAL money. Admin only. */
    'feeCents' => V::int()->min(0)->max(100_000_000)->nullable(),
  ]);
}

/** No look-alike characters; about 78 bits. */
function temporaryPassword(): string {
  $abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  $p = '';
  for ($i = 0; $i < 16; $i++) $p .= ($i && $i % 4 === 0 ? '-' : '') . $abc[random_int(0, strlen($abc) - 1)];
  return $p;
}

/** Serialises every change of access, so two admins cannot remove each other at the same moment. */
function changeAccess(callable $fn): void { locked('hc.people', fn() => db()->tx($fn)); }
function assertAdminRemains(): void {
  if (!db()->raw("SELECT 1 FROM users u JOIN roles r ON r.user_id = u.id AND r.role = 'admin' WHERE u.active = 1 LIMIT 1"))
    throw new AppError(409, 'Това е последният активен админ. Първо дайте тази роля на друг човек.', 'last_admin');
}
function endSessions(string $userId): void { db()->delete('sessions', 'user_id = ?', [$userId]); }
function emailTaken(\Throwable $e): \Throwable { return violates($e, 'users_email_key') ? new AppError(409, 'Вече има човек с този имейл.', 'email_taken') : $e; }

/** Returns the temporary password. It is shown once and stored only as a hash. @return array{id:string,password:string} */
function createPerson(string $actorId, mixed $raw): array {
  $d = V::parse(personSchema(), $raw);
  $roles = $d['roles'];
  unset($d['roles']);
  $password = temporaryPassword();
  $passwordHash = hashPassword($password);
  try {
    $id = db()->tx(function () use ($actorId, $d, $roles, $passwordHash) {
      $id = db()->insert('users', $d + ['passwordHash' => $passwordHash, 'mustChangePassword' => true])['id'];
      foreach ($roles as $role) db()->insert('roles', ['userId' => $id, 'role' => $role]);
      audit($actorId, 'user.create', 'user', $id, ['roles' => $roles]);
      return $id;
    });
  } catch (\PDOException $e) { throw emailTaken($e); }
  return ['id' => $id, 'password' => $password];
}

function updatePerson(string $actorId, string $id, mixed $raw): void {
  $d = V::parse(personSchema(), $raw);
  $wants = $d['roles'];
  unset($d['roles']);
  sort($wants);
  try {
    changeAccess(function () use ($actorId, $id, $d, $wants) {
      $before = db()->get('users', $id, array_keys($d)) ?? throw not_found();
      $had = array_column(db()->select('roles', 'user_id = ?', [$id], ['role']), 'role');
      sort($had);
      db()->update('users', $d, 'id = ?', [$id]);
      if ($had !== $wants) {
        db()->delete('roles', 'user_id = ?', [$id]);
        foreach ($wants as $role) db()->insert('roles', ['userId' => $id, 'role' => $role]);
        assertAdminRemains();
        endSessions($id);
      }
      $fields = [...changedFields($before, $d), ...($had !== $wants ? ['roles'] : [])];
      if ($fields) audit($actorId, 'user.update', 'user', $id, ['fields' => $fields]);
    });
  } catch (\PDOException $e) { throw emailTaken($e); }
}

function setPersonActive(string $actorId, string $id, bool $active): void {
  changeAccess(function () use ($actorId, $id, $active) {
    if (!db()->update('users', ['active' => $active], 'id = ?', [$id])) throw not_found();
    if (!$active) {
      assertAdminRemains();
      endSessions($id);
    }
    audit($actorId, $active ? 'user.activate' : 'user.deactivate', 'user', $id);
  });
}
function resetPassword(string $actorId, string $id): string {
  $password = temporaryPassword();
  $passwordHash = hashPassword($password);
  db()->tx(function () use ($actorId, $id, $passwordHash) {
    if (!db()->update('users', ['passwordHash' => $passwordHash, 'mustChangePassword' => true], 'id = ?', [$id])) throw not_found();
    endSessions($id);
    audit($actorId, 'user.password_reset', 'user', $id);
  });
  return $password;
}
/** The person enrols a new authenticator at the next sign-in. */
function resetSecondFactor(string $actorId, string $id): void {
  db()->tx(function () use ($actorId, $id) {
    if (!db()->update('users', ['totpSecretEnc' => null, 'totpEnabledAt' => null, 'totpLastStep' => null], 'id = ?', [$id])) throw not_found();
    endSessions($id);
    audit($actorId, 'user.mfa_reset', 'user', $id);
  });
}
