<?php
namespace HC;
use function HC\server\auth\session\requirePage;
use function HC\server\inspections\access\requireViewer;
use function HC\server\pages\reports\{clientReport, draftPage, reportPage, versionPage};
use function HC\server\pages\review\reviewPage;
use function HC\server\report\admin\{listReports, reportCounts};
use function HC\server\review\assertCanOpenReview;
use const HC\domain\report\lists\REPORT_VIEWS;

return [
  '/admin/reports' => function (array $p, array $q) {
    $user = requirePage('admin');
    $view = is_string($q['view'] ?? null) && isset(REPORT_VIEWS[$q['view']]) ? $q['view'] : 'review';
    return ['auth/session.requirePage' => $user, 'report/admin.listReports' => listReports($view), 'report/admin.reportCounts' => reportCounts()];
  },
  '/admin/reports/[inspectionId]' => fn(array $p) => ['auth/session.requirePage' => requirePage('admin'), 'pages/reports.reportPage' => reportPage($p['inspectionId']) ?? throw new PageNotFound],
  '/admin/reports/[inspectionId]/preview' => function (array $p) {
    $user = requirePage();
    try { requireViewer($p['inspectionId'], $user); } catch (AppError) { throw new PageNotFound; }
    return ['auth/session.requirePage' => $user, 'inspections/access.requireViewer' => null, 'pages/reports.draftPage' => draftPage(strtolower($p['inspectionId']))];
  },
  '/admin/reports/[inspectionId]/v/[version]' => fn(array $p) => ['auth/session.requirePage' => requirePage('admin'), 'pages/reports.versionPage' => versionPage($p['inspectionId'], $p['version']) ?? throw new PageNotFound],
  '/review' => function () {
    requirePage('admin');
    throw new Redirect('/admin/reports');
  },
  '/review/[inspectionId]' => function (array $p) {
    $user = requirePage('admin');
    if (!V::safe(V::uuid(), $p['inspectionId'])[0]) throw new PageNotFound;
    try { assertCanOpenReview($user, strtolower($p['inspectionId'])); } catch (AppError $e) { throw $e->status === 404 ? new PageNotFound : $e; }
    return ['auth/session.requirePage' => $user, 'review.assertCanOpenReview' => null, 'pages/review.reviewPage' => reviewPage(strtolower($p['inspectionId']))];
  },
  '/r/[token]' => fn(array $p) => ['pages/reports.clientReport' => clientReport($p['token']) ?? throw new PageNotFound],
];
