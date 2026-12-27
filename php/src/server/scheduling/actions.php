<?php
namespace HC\server\scheduling\actions;
use HC\{AppError, V};
use function HC\{action, refresh};
use function HC\domain\schedule\visitStart;
use function HC\server\auth\session\requireUser;
use function HC\server\scheduling\appointments\confirmAppointment;

/** @param mixed $raw {requestId, engineerId, date, time, note?, allowOutsideHours?} */
function confirmVisit(mixed $raw): array {
  return action(function () use ($raw) {
    $actor = requireUser('admin');
    $a = V::parse(V::obj([
      'requestId' => V::uuid(), 'engineerId' => V::uuid(), 'date' => V::date(), 'time' => V::re('/^\d{2}:\d{2}$/D'),
      'note' => V::str()->trim()->max(500)->opt(), 'allowOutsideHours' => V::bool()->def(false),
    ]), $raw);
    $startsAt = visitStart($a['date'], $a['time']) ?? throw new AppError(422, 'Няма такъв час на този ден.', 'invalid');
    $r = confirmAppointment(['startsAt' => $startsAt, 'actor' => $actor] + $a);
    refresh();
    return $r;
  });
}
