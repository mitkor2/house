<?php
namespace HC\domain\report\lists;

const REPORT_VIEWS = [
  'drafts' => ['label' => 'Чернови', 'statuses' => ['in_progress', 'returned']],
  'review' => ['label' => 'За проверка', 'statuses' => ['submitted', 'in_review']],
  'approved' => ['label' => 'За изпращане', 'statuses' => ['approved']],
  'sent' => ['label' => 'Изпратени', 'statuses' => ['sent', 'closed']],
];
