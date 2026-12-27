<?php
namespace HC\domain\checklist\types;

/** Lengths are stored in mm and areas in dm2 whatever unit the label asks for. The shapes are described in src/domain/checklist/types.ts. */
function numberUnit(array $item): string {
  if (str_contains($item['label'], '(кв.м)')) return 'm2';
  return str_contains($item['label'], '(см)') ? 'cm' : 'm';
}
