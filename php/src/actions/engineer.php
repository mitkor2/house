<?php
namespace HC;
use function HC\server\auth\session\requireUser;
use function HC\server\findings\edit\{addManualFinding, dismissFinding, placeOnPlan, restoreFinding, updateFinding};
use function HC\server\inspections\submit\submitInspection;
use function HC\server\inspections\visits\openInspection;

$id = fn(mixed $s) => V::parse(V::uuid(), $s);
$at = 'engineer/inspections/[id]/findings/actions';
/** Ownership and state are checked inside each call, under the inspection lock. */
return [
  'engineer/actions.openVisit' => fn($_, FormData $form) => action(function () use ($form, $id) {
    $user = requireUser('engineer');
    throw new Redirect('/engineer/inspections/' . openInspection($user['id'], $id($form->get('requestId'))));
  }),
  "$at.saveFinding" => fn($inspectionId, $findingId, $patch) => action(function () use ($inspectionId, $findingId, $patch, $id) { updateFinding(requireUser('engineer'), 'engineer', $id($inspectionId), $id($findingId), $patch); }),
  "$at.dismiss" => fn($inspectionId, $findingId, $reason) => action(function () use ($inspectionId, $findingId, $reason, $id) { dismissFinding(requireUser('engineer'), $id($inspectionId), $id($findingId), $reason); }),
  "$at.restore" => fn($inspectionId, $findingId) => action(function () use ($inspectionId, $findingId, $id) { restoreFinding(requireUser('engineer'), $id($inspectionId), $id($findingId)); }),
  "$at.addFinding" => fn($inspectionId, $finding) => action(function () use ($inspectionId, $finding, $id) { addManualFinding(requireUser('engineer'), $id($inspectionId), $finding); }),
  "$at.place" => fn($inspectionId, $findingId, $planId, $point) => action(function () use ($inspectionId, $findingId, $planId, $point, $id) { placeOnPlan(requireUser('engineer'), $id($inspectionId), $id($findingId), $id($planId), $point); }),
  "$at.submit" => fn($inspectionId, $confirmedMissing) => action(function () use ($inspectionId, $confirmedMissing, $id) {
    submitInspection(requireUser('engineer'), $id($inspectionId), ['confirmedMissing' => V::parse(V::arr(V::str()->max(120), 2000), $confirmedMissing)]);
  }),
];
