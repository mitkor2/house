<?php
namespace HC;
use function HC\domain\time\sofiaToUtc;
use function HC\server\auth\session\requireUser;
use function HC\server\maintenance\eraseClient;
use function HC\server\rate_limit\enforceIp;
use function HC\server\requests\calls\{cancelRequest, closeRequest, recordCall, returnToCalling};
use function HC\server\requests\submit\{addCallRequest, submitRequest};
use function HC\server\requests\update\{applyPrice, setManualPrice, updateDetails, updateInternal};
use function HC\server\scheduling\actions\confirmVisit;

$id = fn(mixed $v): string => V::parse(V::uuid(), $v);
$note = fn() => V::str()->trim()->max(1000, 'Най-много 1000 знака.');
$cents = fn(mixed $v): ?int => V::parse(V::int()->nullable(), $v);
$reason = fn(mixed $input): array => V::parse(V::obj(['requestId' => V::uuid(), 'reason' => $note()->min(1, 'Напишете причина.')]), $input);
/** Every action below is for admins; the role is checked before the input. */
$admin = fn(callable $fn) => fn(mixed ...$args) => action(fn() => $fn(requireUser('admin'), ...$args));
/** Anything a browser may send as fields. */
$fields = fn(mixed $v): array => is_array($v) || $v instanceof \stdClass ? (array) $v : throw new Invalid(['' => V::DEFAULT]);

return [
  'admin/requests/new/actions.addCallRequestAction' => $admin(fn(array $actor, mixed $input = null) => addCallRequest(['input' => $input, 'actor' => $actor])),
  'admin/requests/[id]/actions.recordCallAction' => $admin(function (array $actor, mixed $input = null) use ($note) {
    $a = V::parse(V::obj([
      'requestId' => V::uuid(), 'attemptId' => V::uuid(), 'outcome' => V::enum(['talked', 'no_answer', 'call_later', 'declined']), 'note' => $note()->opt(),
      'callback' => V::obj(['date' => V::date(), 'time' => V::re('/^([01]\d|2[0-3]):[0-5]\d$/D')])->opt(),
    ]), $input);
    return recordCall($a + ['callbackAt' => isset($a['callback']) ? sofiaToUtc($a['callback']['date'], $a['callback']['time']) : null, 'actor' => $actor]);
  }),
  'admin/requests/[id]/actions.cancelRequestAction' => $admin(fn(array $actor, mixed $input = null) => cancelRequest($reason($input) + ['actor' => $actor])),
  'admin/requests/[id]/actions.returnToCallingAction' => $admin(fn(array $actor, mixed $input = null) => returnToCalling($reason($input) + ['actor' => $actor])),
  'admin/requests/[id]/actions.saveDetailsAction' => $admin(fn(array $actor, mixed $r = null, mixed $input = null) => updateDetails(['requestId' => $id($r), 'input' => $fields($input), 'actor' => $actor])),
  'admin/requests/[id]/actions.saveInternalAction' => $admin(fn(array $actor, mixed $r = null, mixed $input = null) => updateInternal(['requestId' => $id($r), 'input' => $fields($input), 'actor' => $actor])),
  'admin/requests/[id]/actions.applyPriceAction' => $admin(fn(array $actor, mixed $r = null, mixed $shown = null) => applyPrice(['requestId' => $id($r), 'expectedGrossCents' => $cents($shown), 'actor' => $actor])),
  'admin/requests/[id]/actions.setManualPriceAction' => $admin(fn(array $actor, mixed $r = null, mixed $price = null, mixed $shown = null) => setManualPrice(['requestId' => $id($r), 'price' => V::parse(V::str(), $price), 'expectedGrossCents' => $cents($shown), 'actor' => $actor])),
  'admin/requests/[id]/actions.closeRequestAction' => $admin(fn(array $actor, mixed $r = null) => closeRequest(['requestId' => $id($r), 'actor' => $actor])),
  'server/scheduling/actions.confirmVisit' => fn(mixed $input = null) => confirmVisit($input),
  'admin/clients/[id]/actions.erase' => $admin(function (array $actor, mixed $clientId = null, mixed $_ = null, mixed $form = null) use ($id) {
    if (js_trim($form instanceof FormData ? $form->get('confirm') ?? '' : '') !== 'ИЗТРИЙ') throw new AppError(422, 'Напишете ИЗТРИЙ, за да потвърдите.', 'confirm');
    eraseClient($id($clientId), $actor);
    refresh();
  }),
  '(site)/zayavi/actions.submit' => fn(mixed $input = null) => action(function () use ($input) {
    enforceIp('request-ip', 10, 3600);
    return submitRequest($input);
  }),
];
