<?php
namespace HC\server\requests\access;
use HC\AppError;
use function HC\{db, forbidden, not_found};

/** Second line of defence behind requireUser('admin'): these functions touch internal money and personal data. */
function assertAdmin(array $actor): void { if (!in_array('admin', $actor['roles'], true)) throw forbidden(); }
/** Replaces the hash of the tracking link once the personal data of a request is erased. */
const ERASED = 'erased:';
/** @param array $r {trackTokenHash} */
function isErased(array $r): bool { return str_starts_with($r['trackTokenHash'], ERASED); }
/** Nothing personal may be written back: a second erasure would not find it. */
function erased(): AppError { return new AppError(409, 'Личните данни по тази заявка са изтрити и тя не се променя.', 'erased'); }
/** Serialises everything that happens to one request, in the same order as transition(). Call it inside db()->tx(). */
function lockRequest(string $id): void {
  $r = db()->lock('requests', $id, ['trackTokenHash']) ?? throw not_found();
  if (isErased($r)) throw erased();
}
