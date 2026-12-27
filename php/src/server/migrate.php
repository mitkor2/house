<?php
namespace HC;

function migrate(): int {
  db()->exec('CREATE TABLE IF NOT EXISTS _migrations (name VARCHAR(191) NOT NULL PRIMARY KEY, applied_at DATETIME(3) NOT NULL) ENGINE=InnoDB');
  $done = array_column(db()->raw('SELECT name FROM _migrations'), 'name');
  $n = 0;
  foreach (glob(dirname(__DIR__, 2) . '/migrations/*.sql') as $file) {
    if (in_array($name = basename($file), $done, true)) continue;
    $sql = preg_replace('/^--.*$/m', '', file_get_contents($file));
    // Everything between CREATE TRIGGER and a line with // is one statement.
    foreach (preg_split('/(?=CREATE TRIGGER)|^\/\/\s*$/m', $sql) as $part)
      foreach (str_starts_with(trim($part), 'CREATE TRIGGER') ? [rtrim(trim($part), ';')] : preg_split('/;\s*$/m', $part) as $q) if (trim($q) !== '') db()->pdo->exec($q);
    db()->exec('INSERT INTO _migrations VALUES (?, ?)', [$name, now()]);
    $n++;
  }
  return $n;
}
