<?php
namespace HC;
use function HC\domain\units\parseScaled;
use function HC\server\audit\audit;
use function HC\server\auth\session\requireUser;

$input = fn() => V::obj([
  'name' => V::str()->trim()->min(1, 'Напишете име.')->max(200),
  'code' => V::str()->trim()->map(mb_strtoupper(...))->match('/^[A-Z0-9-]{2,30}$/D', 'От 2 до 30 латински букви, цифри или тире.'),
  'kind' => V::enum(['broker', 'agency', 'credit_consultant', 'other']),
  'contact' => V::str()->trim()->max(500)->map(fn($s) => $s === '' ? null : $s),
  'discount' => V::str()->trim()->refine(fn($s) => $s === '' || parseScaled($s, 2) !== null, 'Напишете сума в евро, например 15 или 15,50.')->map(fn($s) => $s === '' ? null : parseScaled($s, 2)),
  'active' => V::literal('on')->opt(),
]);
return [
  /** id = null creates. */
  'admin/partners/actions.savePartner' => fn(?string $id, $_, FormData $form) => action(function () use ($id, $form, $input) {
    $actor = requireUser('admin');
    $d = V::parse($input(), $form->all());
    $data = ['name' => $d['name'], 'code' => $d['code'], 'kind' => $d['kind'], 'contact' => $d['contact'], 'active' => isset($d['active']), 'discountCents' => $d['discount']];
    try {
      db()->tx(function () use ($id, $data, $actor) {
        $before = $id === null ? null : (db()->get('partners', V::parse(V::uuid(), $id)) ?? throw not_found());
        if ($before) db()->update('partners', $data, 'id = ?', [$before['id']]);
        else $id = db()->insert('partners', $data)['id'];
        $changed = $before ? array_values(array_filter(array_keys($data), fn($k) => $before[$k] !== $data[$k])) : [];
        audit($actor['id'], $before ? 'partner.updated' : 'partner.created', 'partner', $before['id'] ?? $id, ['changed' => $changed]);
      });
    } catch (\PDOException $e) {
      throw violates($e, 'partners_code_key') ? new AppError(409, 'Този код вече се ползва от друг партньор.', 'code_taken') : $e;
    }
    throw new Redirect('/admin/partners');
  }),
  'admin/partners/actions.deletePartner' => fn(string $id) => action(function () use ($id) {
    $actor = requireUser('admin');
    $id = V::parse(V::uuid(), $id);
    db()->tx(function () use ($id, $actor) {
      if (db()->count('requests', 'partner_id = ?', [$id])) throw new AppError(409, 'Партньорът има заявки. Вместо да го триете, го изключете.', 'has_requests');
      if (!db()->delete('partners', 'id = ?', [$id])) throw not_found();
      audit($actor['id'], 'partner.deleted', 'partner', $id);
    });
    throw new Redirect('/admin/partners');
  }),
];
