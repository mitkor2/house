<?php
namespace HC\server\seed\demo;
use function HC\db;
use function HC\server\auth\password\hashPassword;

const DEMO_PASSWORD = 'demo-parola-2026';
/** Invented people for development. */
const DEMO_USERS = [
  ['email' => 'admin@demo.invalid', 'name' => 'Демо Админ', 'roles' => ['admin']],
  ['email' => 'engineer@demo.invalid', 'name' => 'Демо Инженер Първи', 'roles' => ['engineer'], 'feeCents' => 7777],
  ['email' => 'engineer2@demo.invalid', 'name' => 'Демо Инженер Втори', 'roles' => ['engineer', 'reviewer'], 'feeCents' => 8888],
  ['email' => 'reviewer@demo.invalid', 'name' => 'Демо Проверяващ', 'roles' => ['reviewer']],
];
function seedDemoUsers(): void {
  $passwordHash = hashPassword(DEMO_PASSWORD);
  foreach (DEMO_USERS as $u) {
    $roles = $u['roles'];
    unset($u['roles']);
    if (db()->count('users', 'email = ?', [$u['email']])) continue;
    db()->tx(function () use ($u, $roles, $passwordHash) {
      $id = db()->insert('users', $u + ['passwordHash' => $passwordHash])['id'];
      foreach ($roles as $role) db()->insert('roles', ['userId' => $id, 'role' => $role]);
    });
  }
}
