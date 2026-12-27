<?php
namespace HC\server\audit;
use function HC\{db, obj};

/** details: ids, statuses and changed field names only. No names, phones, addresses. */
function audit(?string $actorId, string $action, string $entity, ?string $entityId = null, array $details = []): void {
  db()->insert('audit_log', ['actorId' => $actorId, 'action' => $action, 'entity' => $entity, 'entityId' => $entityId, 'details' => obj($details)]);
}
