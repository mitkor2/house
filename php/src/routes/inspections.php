<?php
namespace HC;
use function HC\server\auth\session\requireUser;
use function HC\server\inspections\access\{readJson, readLimited, requireOwnInspection, too_large, unreadable};
use function HC\server\inspections\bootstrap\bootstrapInspection;
use function HC\server\inspections\photos\{photoUrl, uploadPhoto};
use function HC\server\inspections\sync\syncInspection;
use function HC\server\storage\{storage, verifyLocalUrl};
use const HC\domain\sync\{MAX_PHOTO_BYTES, MAX_SYNC_BODY};

return [
  'GET /api/inspections/[id]' => function (array $p): Response {
    $user = requireUser('engineer');
    return Response::json(bootstrapInspection($p['id'], $user));
  },
  'POST /api/inspections/[id]/sync' => function (array $p): Response {
    assert_same_origin();
    $user = requireUser('engineer');
    return Response::json(syncInspection($p['id'], $user, readJson(readLimited(MAX_SYNC_BODY))));
  },
  /** multipart/form-data: meta (JSON, see photoMetaSchema) and file. PHP has already read the body, or dropped it when it was over post_max_size. */
  'POST /api/inspections/[id]/photos' => function (array $p): Response {
    assert_same_origin();
    $user = requireUser('engineer');
    requireOwnInspection($p['id'], $user);
    $max = MAX_PHOTO_BYTES + 50_000;
    $file = $_FILES['file'] ?? null;
    $error = is_array($file) && is_int($file['error']) ? $file['error'] : null;
    if ((int) req()->header('content-length') > $max || $error === UPLOAD_ERR_INI_SIZE || ($error === UPLOAD_ERR_OK && $file['size'] > $max)) throw too_large();
    // The server could not keep the file: the device should try again, not give up.
    if ($error !== null && $error >= UPLOAD_ERR_NO_TMP_DIR) throw new \RuntimeException("upload error $error");
    if ($error !== UPLOAD_ERR_OK || !is_string($_POST['meta'] ?? null)) throw unreadable();
    return Response::json(uploadPhoto($p['id'], $user, readJson($_POST['meta']), file_get_contents($file['tmp_name'])));
  },
  /** Stable address for <img>: checks rights every time and redirects to a link that lives minutes. ?v=view|report|original */
  'GET /api/inspections/[id]/photos/[photoId]' => function (array $p): Response {
    $user = requireUser();
    if (!V::safe(V::uuid(), $p['photoId'])[0]) throw not_found();
    $v = req()->query['v'] ?? null;
    return Response::redirect(photoUrl($p['id'], $p['photoId'], $user, in_array($v, ['report', 'original'], true) ? $v : 'view'), 302);
  },
  /** Serves signed links of the local storage driver. S3 links go straight to the bucket. */
  'GET /api/files' => function (): Response {
    $file = cfg()['storage_driver'] === 'local' ? verifyLocalUrl(req()->query) : null;
    if (!$file) return new Response('Връзката е изтекла.', 403, ['Content-Type' => 'text/plain; charset=utf-8']);
    try { $data = storage()->get($file['key']); } catch (\RuntimeException) { return new Response('', 404); }
    $type = ['jpg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp', 'pdf' => 'application/pdf'][pathinfo($file['key'], PATHINFO_EXTENSION)] ?? 'application/octet-stream';
    return new Response($data, 200, ['Content-Type' => $type, 'Cache-Control' => 'private, max-age=240'] + ($file['disposition'] ? ['Content-Disposition' => $file['disposition']] : []));
  },
];
