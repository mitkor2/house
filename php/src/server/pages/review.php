<?php
namespace HC\server\pages\review;
use function HC\server\findings\view\{loadInspectionView, loadTemplates};
use function HC\server\review\{approvalBlockers, reviewQueue};

function reviewLists(): array { return ['queue' => reviewQueue(['submitted', 'in_review']), 'done' => reviewQueue(['approved', 'sent', 'closed'], 20)]; }
/** The caller has checked assertCanOpenReview(). */
function reviewPage(string $inspectionId): array { return ['view' => loadInspectionView($inspectionId), 'templates' => loadTemplates(), 'blockers' => approvalBlockers($inspectionId)]; }
