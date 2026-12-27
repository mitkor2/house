<?php
namespace HC\server\pages\review;
use function HC\server\findings\view\{loadInspectionView, loadTemplates};
use function HC\server\review\approvalBlockers;

/** The caller has checked assertCanOpenReview(). */
function reviewPage(string $inspectionId): array { return ['view' => loadInspectionView($inspectionId), 'templates' => loadTemplates(), 'blockers' => approvalBlockers($inspectionId)]; }
