<?php
namespace HC;
use function HC\server\audit\audit;
use function HC\server\auth\password\{hashPassword, verifyPassword};
use function HC\server\auth\session\{createSession, currentUser, destroySession, pendingSession};
use function HC\server\auth\totp\consumeTotp;
use function HC\server\rate_limit\{enforce, enforceLogin};

return [
  'login/actions.login' => fn($_, FormData $form) => action(function () use ($form) {
    $d = V::parse(V::obj(['email' => V::str()->max(200), 'password' => V::str()->max(200)]), $form->all());
    $email = mb_strtolower(js_trim($d['email']));
    enforceLogin($email);
    $user = db()->one('users', 'email = ?', [$email], ['id', 'passwordHash', 'active', 'totpEnabledAt']);
    $ok = verifyPassword($user && $user['active'] ? $user['passwordHash'] : null, $d['password']);
    if (!$ok || !$user) throw new AppError(401, 'Грешен имейл или парола.');
    destroySession();
    $needsMfa = $user['totpEnabledAt'] !== null || db()->count('roles', "user_id = ? AND role = 'admin'", [$user['id']]) > 0;
    createSession($user['id'], !$needsMfa);
    if (!$needsMfa) {
      audit($user['id'], 'auth.login', 'user', $user['id']);
      throw new Redirect('/home');
    }
    throw new Redirect($user['totpEnabledAt'] ? '/login/verify' : '/login/enroll');
  }),
  'login/actions.verifyCode' => fn($_, FormData $form) => action(function () use ($form) {
    $s = pendingSession() ?? throw new Redirect('/login');
    enforce('totp', $s['userId'], 8, 900);
    if (!consumeTotp($s['userId'], $form->get('code') ?? '')) throw new AppError(401, 'Кодът не е верен или е използван.');
    $enrolled = !$s['user']['totpEnabledAt'];
    if ($enrolled) db()->update('users', ['totpEnabledAt' => now()], 'id = ?', [$s['userId']]);
    // A fresh token after the second factor prevents session fixation.
    destroySession();
    createSession($s['userId'], true);
    audit($s['userId'], $enrolled ? 'auth.mfa_enrolled' : 'auth.login', 'user', $s['userId']);
    throw new Redirect('/home');
  }),
  'login/actions.logout' => function () { destroySession(); throw new Redirect('/login'); },

  /** Ends every other session of this person. */
  'password/actions.changePassword' => fn($_, FormData $form) => action(function () use ($form) {
    $user = currentUser() ?? throw new Redirect('/login');
    $schema = V::obj(['current' => V::str()->max(200), 'next' => V::str()->min(12, 'Поне 12 знака.')->max(200), 'repeat' => V::str()->max(200)])
      ->refine(fn($d) => $d['next'] === $d['repeat'], 'Двете пароли не съвпадат.', 'repeat')
      ->refine(fn($d) => $d['next'] !== $d['current'], 'Изберете нова парола.', 'next');
    $d = V::parse($schema, $form->all());
    enforce('password', $user['id'], 8, 900);
    if (!verifyPassword(db()->get('users', $user['id'], ['passwordHash'])['passwordHash'], $d['current'])) throw new AppError(401, 'Сегашната парола не е вярна.');
    $next = hashPassword($d['next']);
    db()->tx(function () use ($user, $next) {
      db()->update('users', ['passwordHash' => $next, 'mustChangePassword' => false], 'id = ?', [$user['id']]);
      db()->delete('sessions', 'user_id = ?', [$user['id']]);
      audit($user['id'], 'auth.password_changed', 'user', $user['id']);
    });
    destroySession();
    createSession($user['id'], true);
    throw new Redirect('/home');
  }),
];
