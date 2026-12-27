<?php
namespace HC;
use function HC\server\auth\session\requireUser;
use function HC\server\findings\edit\updateFinding;
use function HC\server\rate_limit\enforceIp;
use function HC\server\report\admin\{extendLink, retryPdf, revokeLink, sendReport};
use function HC\server\report\deliver\resendReport;
use function HC\server\report\share\{createShare, revokeShare};
use function HC\server\review\{approveInspection, reopenForCorrection, returnToEngineer, saveSummary, startReview};

$known = fn(mixed $x): string => V::safe(V::uuid(), $x)[0] ? strtolower($x) : throw not_found();
$id = fn(mixed $x): string => strtolower(V::parse(V::uuid(), $x));
$text = fn(mixed $x): string => V::parse(V::str(), $x);
/** Every action in admin/reports is admin only. */
$admin = fn(callable $fn) => action(function () use ($fn) { $fn(requireUser('admin')); refresh(); });
/** State, assignment and „not the engineer“ are checked inside each call, under the inspection lock. */
$review = fn(callable $fn) => action(function () use ($fn) { $fn(requireUser('reviewer')); });

return [
  'admin/reports/actions.sendAction' => fn(mixed $inspectionId, mixed $email) => $admin(function ($u) use ($known, $inspectionId, $email) {
    $email = is_string($email) ? mb_strtolower(js_trim($email)) : '';
    sendReport($u, $known($inspectionId), $email === '' ? null : V::parse(V::email('Въведете валиден имейл.')->max(200), $email));
  }),
  'admin/reports/actions.resendAction' => fn(mixed $reportId) => $admin(fn($u) => resendReport($known($reportId), $u['id'])),
  'admin/reports/actions.retryPdfAction' => fn(mixed $inspectionId) => $admin(fn() => retryPdf($known($inspectionId))),
  'admin/reports/actions.revokeLinkAction' => fn(mixed $linkId) => $admin(fn($u) => revokeLink($u['id'], $known($linkId))),
  'admin/reports/actions.extendLinkAction' => fn(mixed $linkId) => $admin(fn($u) => extendLink($u['id'], $known($linkId))),

  'review/[inspectionId]/actions.start' => fn(mixed $i) => $review(fn($u) => startReview($u, $id($i))),
  'review/[inspectionId]/actions.saveFinding' => fn(mixed $i, mixed $findingId, mixed $patch) => $review(fn($u) => updateFinding($u, 'reviewer', $id($i), $id($findingId), $patch)),
  'review/[inspectionId]/actions.summary' => fn(mixed $i, mixed $summary, mixed $confirm) => $review(fn($u) => saveSummary($u, $id($i), $text($summary), $confirm === true)),
  'review/[inspectionId]/actions.sendBack' => fn(mixed $i, mixed $note) => $review(fn($u) => returnToEngineer($u, $id($i), $text($note))),
  'review/[inspectionId]/actions.approve' => fn(mixed $i) => $review(fn($u) => approveInspection($u, $id($i))),
  'review/[inspectionId]/actions.reopen' => fn(mixed $i, mixed $reason) => $review(fn($u) => reopenForCorrection($u, $id($i), $text($reason))),

  'r/[token]/actions.createShareAction' => fn(mixed $input) => action(function () use ($input) {
    enforceIp('report-share', 20, 3600);
    $a = V::parse(V::obj(['token' => V::str()->max(100), 'label' => V::str()->trim()->max(60, 'До 60 знака.')]), $input);
    $url = createShare($a['token'], $a['label'])['url'];
    refresh();
    return ['url' => $url];
  }),
  'r/[token]/actions.revokeShareAction' => fn(mixed $input) => action(function () use ($input) {
    [$ok, $a] = V::safe(V::obj(['token' => V::str()->max(100), 'linkId' => V::uuid()]), $input);
    if (!$ok) throw not_found();
    revokeShare($a['token'], strtolower($a['linkId']));
    refresh();
  }),
];
