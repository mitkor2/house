<?php
namespace HC;
use function HC\domain\report\view\{fileName, photosOf};
use function HC\server\auth\session\requireUser;
use function HC\server\inspections\access\requireViewer;
use function HC\server\rate_limit\enforceIp;
use function HC\server\report\admin\storedVersion;
use function HC\server\report\docx\reportDocx;
use function HC\server\report\links\openReportLink;
use function HC\server\report\photos\loadPhotos;
use function HC\server\storage\{disposition, storage};

return [
  /** Any approved version, old ones included, for the team: the stored PDF or an editable Word copy. */
  'GET /admin/reports/[inspectionId]/v/[version]/[format]' => function (array $p): Response {
    $user = requireUser();
    requireViewer($p['inspectionId'], $user);
    if (!preg_match('/^\d{1,4}$/D', $p['version']) || !in_array($p['format'], ['pdf', 'docx'], true)) throw not_found();
    $v = storedVersion(strtolower($p['inspectionId']), (int) $p['version']);
    $name = fileName($v['snapshot'], $p['format']);
    if ($p['format'] === 'pdf') {
      if (!$v['pdfKey']) throw new AppError(409, 'PDF файлът още се прави.', 'pdf_pending');
      return Response::redirect(storage()->signedUrl($v['pdfKey'], 120, $name), 302);
    }
    return new Response(reportDocx($v['snapshot'], loadPhotos($v['snapshot'])), 200, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition' => disposition($name), 'Cache-Control' => 'private, no-store']);
  },
  'GET /r/[token]/pdf' => function (array $p): Response {
    enforceIp('report-pdf', 30, 300);
    $link = openReportLink($p['token']);
    // The page explains in words why the link does not work.
    if (!$link) return Response::redirect('/r/' . rawurlencode($p['token']), 302);
    return Response::redirect(storage()->signedUrl($link['version']['pdfKey'], 120, fileName($link['version']['snapshot'], 'pdf')), 302);
  },
  /** Checks the link on every picture, then hands out a short-lived address. Only pictures printed in the report. */
  'GET /r/[token]/photo/[photoId]' => function (array $p): Response {
    $link = openReportLink($p['token']);
    foreach ($link ? photosOf($link['version']['snapshot']) : [] as $photo) if ($photo['id'] === $p['photoId']) return Response::redirect(storage()->signedUrl($photo['storageKey'], 60), 302);
    throw not_found();
  },
];
