<?php
// php bin/admin.php <email> <name>: the first admin, with a temporary password shown once and changed at the first sign-in.
namespace HC;
require __DIR__ . '/../src/bootstrap.php';
if (PHP_SAPI !== 'cli') exit;
$fail = function (string $m): never { fwrite(STDERR, "$m\n"); exit(1); };
[$email, $name] = [mb_strtolower(js_trim($argv[1] ?? '')), js_trim(implode(' ', array_slice($argv, 2)))];
if ($email === '' || $name === '') $fail('php bin/admin.php <имейл> <име>');
if (!V::safe(V::email()->max(200), $email)[0]) $fail('Проверете имейла.');
if (js_len($name) < 2 || js_len($name) > 120) $fail('Напишете име.');
if (db()->count('roles', "role = 'admin'")) { echo "Вече има админ, нищо не е променено.\n"; exit; }
if (db()->count('users', 'email = ?', [$email])) $fail('Вече има човек с този имейл.');
$password = server\config\people\temporaryPassword();
db()->tx(function () use ($email, $name, $password) {
  $id = db()->insert('users', ['email' => $email, 'name' => $name, 'passwordHash' => server\auth\password\hashPassword($password), 'mustChangePassword' => true])['id'];
  foreach (domain\workflow\fullRoles(['admin']) as $role) db()->insert('roles', ['userId' => $id, 'role' => $role]);
  server\audit\audit(null, 'user.create', 'user', $id, ['roles' => ['admin']]);
});
echo "Админът е създаден.\nВременна парола (показва се само сега): $password\n";
