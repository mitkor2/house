<?php
namespace HC;
use function HC\server\auth\session\{currentUser, pendingSession, requirePage};
use function HC\server\pages\login\enrolment;

/** Only what the pages read: never the hash or the encrypted secret of the pending person. */
$pending = function (bool $enrolled): array {
  $s = pendingSession() ?? throw new Redirect('/login');
  if (($s['user']['totpEnabledAt'] !== null) !== $enrolled) throw new Redirect($enrolled ? '/login/enroll' : '/login/verify');
  return ['userId' => $s['userId'], 'user' => ['totpEnabledAt' => $s['user']['totpEnabledAt']]];
};
return [
  '/login' => fn() => currentUser() ? throw new Redirect('/home') : ['auth/session.currentUser' => null],
  '/login/enroll' => function () use ($pending) { $s = $pending(false); return ['auth/session.pendingSession' => $s, 'pages/login.enrolment' => enrolment($s['userId'])]; },
  '/login/verify' => fn() => ['auth/session.pendingSession' => $pending(true)],
  '/password' => fn() => ['auth/session.currentUser' => currentUser() ?? throw new Redirect('/login')],
  /** Sends each person to the workspace of their first role. */
  '/home' => function () {
    $u = requirePage();
    foreach (['admin' => '/admin', 'engineer' => '/engineer', 'reviewer' => '/review'] as $role => $to) if (in_array($role, $u['roles'], true)) throw new Redirect($to);
    return ['auth/session.requirePage' => $u];
  },
];
