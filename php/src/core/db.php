<?php
namespace HC;

/**
 * Small typed layer over PDO. Rows come back with the camelCase names of prisma/schema.prisma and real types
 * (bool, int, UTC DateTimeImmutable, decoded JSON). WHERE and ORDER BY are plain SQL with snake_case columns and
 * `?` or `:name` parameters; an array parameter for `?` becomes a list, so write `status IN (?)`.
 */
final class DB {
  public \PDO $pdo;
  private int $depth = 0;
  /** @var array<string, array<string, array{0:string,1:string}>> */
  private static array $schema;

  public function __construct() {
    self::$schema ??= require __DIR__ . '/schema.php';
    $c = cfg();
    $this->pdo = new \PDO($c['db_dsn'], $c['db_user'], $c['db_password'], [
      \PDO::ATTR_ERRMODE => \PDO::ERRMODE_EXCEPTION, \PDO::ATTR_DEFAULT_FETCH_MODE => \PDO::FETCH_ASSOC, \PDO::ATTR_EMULATE_PREPARES => false,
      (defined('Pdo\Mysql::ATTR_FOUND_ROWS') ? \Pdo\Mysql::ATTR_FOUND_ROWS : \PDO::MYSQL_ATTR_FOUND_ROWS) => true,
    ]);
    $this->pdo->exec("SET NAMES utf8mb4 COLLATE utf8mb4_nopad_bin, time_zone = '+00:00', sql_mode = 'STRICT_ALL_TABLES,NO_ENGINE_SUBSTITUTION,ERROR_FOR_DIVISION_BY_ZERO', innodb_lock_wait_timeout = 15");
    $this->pdo->exec('SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED');
  }

  private function run(string $sql, array $params): \PDOStatement {
    if ($params && array_is_list($params) && array_filter($params, is_array(...))) {
      $flat = []; $i = 0;
      $sql = preg_replace_callback('/\?/', function () use ($params, &$i, &$flat) {
        $p = $params[$i++];
        if (!is_array($p)) { $flat[] = $p; return '?'; }
        if ($p === []) return 'NULL';
        array_push($flat, ...array_values($p));
        return implode(',', array_fill(0, count($p), '?'));
      }, $sql);
      $params = $flat;
    }
    $st = $this->pdo->prepare($sql);
    foreach ($params as $k => $v) {
      $v = $v instanceof \DateTimeInterface ? \DateTimeImmutable::createFromInterface($v)->setTimezone(utc())->format('Y-m-d H:i:s.v') : ($v instanceof \BackedEnum ? $v->value : (is_bool($v) ? (int) $v : $v));
      $st->bindValue(is_int($k) ? $k + 1 : $k, is_float($v) ? json_encode($v) : $v, is_int($v) ? \PDO::PARAM_INT : ($v === null ? \PDO::PARAM_NULL : \PDO::PARAM_STR));
    }
    $st->execute();
    return $st;
  }
  /** Raw rows with the column names of the query, untyped apart from integers. */
  public function raw(string $sql, array $params = []): array { return $this->run($sql, $params)->fetchAll(); }
  /** Returns matched rows for UPDATE, not only changed ones. */
  public function exec(string $sql, array $params = []): int { return $this->run($sql, $params)->rowCount(); }

  /** Types one raw row of $table. Unknown columns pass through. */
  public static function typed(string $table, array $row): array {
    static $byCol = [];
    $map = $byCol[$table] ??= (function () use ($table) { $m = []; foreach (self::$schema[$table] as $f => [$c, $t]) $m[$c] = [$f, $t]; return $m; })();
    $out = [];
    foreach ($row as $c => $v) {
      [$f, $t] = $map[$c] ?? [$c, 'raw'];
      $out[$f] = $v === null ? null : match ($t) { 'bool' => (bool) $v, 'int' => (int) $v, 'float' => (float) $v, 'json' => json_dec($v), 'datetime', 'date' => date_utc($v), default => $v };
    }
    return $out;
  }
  /**
   * @param string|array $fields '*' or camelCase field names
   * @param string $tail ORDER BY / LIMIT / FOR UPDATE
   */
  public function select(string $table, string $where = '1', array $params = [], string|array $fields = '*', string $tail = ''): array {
    $cols = implode(', ', array_map(fn($f) => '`' . self::$schema[$table][$f][0] . '`', $fields === '*' ? array_keys(self::$schema[$table]) : $fields));
    return array_map(fn($r) => self::typed($table, $r), $this->raw("SELECT $cols FROM `$table` WHERE $where $tail", $params));
  }
  public function one(string $table, string $where, array $params = [], string|array $fields = '*', string $tail = ''): ?array { return $this->select($table, $where, $params, $fields, "$tail LIMIT 1")[0] ?? null; }
  public function get(string $table, ?string $id, string|array $fields = '*'): ?array { return $id === null ? null : $this->one($table, 'id = ?', [$id], $fields); }
  /** SELECT ... FOR UPDATE of one row by id. */
  public function lock(string $table, string $id, string|array $fields = '*'): ?array { return $this->select($table, 'id = ?', [$id], $fields, 'LIMIT 1 FOR UPDATE')[0] ?? null; }
  public function count(string $table, string $where = '1', array $params = []): int { return (int) $this->raw("SELECT COUNT(*) AS n FROM `$table` WHERE $where", $params)[0]['n']; }

  private function values(string $table, array $data): array {
    $out = [];
    foreach ($data as $f => $v) {
      [$c, $t] = self::$schema[$table][$f] ?? throw new \LogicException("$table.$f does not exist");
      $out[$c] = $v === null ? null : match ($t) { 'json' => json_enc($v), 'date' => $v instanceof \DateTimeInterface ? $v->format('Y-m-d') : $v, default => $v };
    }
    return $out;
  }
  /** Fills in id and updatedAt. Returns the row as written (without columns the database fills in). */
  public function insert(string $table, array $data): array {
    $s = self::$schema[$table];
    if (isset($s['id']) && $s['id'][1] === 'string' && !isset($data['id'])) $data = ['id' => uuid()] + $data;
    if (isset($s['updatedAt']) && !isset($data['updatedAt'])) $data['updatedAt'] = now();
    if (isset($s['createdAt']) && !isset($data['createdAt'])) $data['createdAt'] = now();
    $v = $this->values($table, $data);
    $this->exec("INSERT INTO `$table` (" . implode(',', array_map(fn($c) => "`$c`", array_keys($v))) . ') VALUES (' . implode(',', array_fill(0, count($v), '?')) . ')', array_values($v));
    return $data;
  }
  /** For values built in SQL use exec(). $params are positional. */
  public function update(string $table, array $data, string $where, array $params): int {
    if (isset(self::$schema[$table]['updatedAt']) && !isset($data['updatedAt'])) $data['updatedAt'] = now();
    $v = $this->values($table, $data);
    return $this->exec("UPDATE `$table` SET " . implode(', ', array_map(fn($c) => "`$c` = ?", array_keys($v))) . " WHERE $where", [...array_values($v), ...$params]);
  }
  public function delete(string $table, string $where, array $params): int { return $this->exec("DELETE FROM `$table` WHERE $where", $params); }

  /** Nested calls join the outer transaction. A deadlock victim is run again, so $fn must do nothing outside the database. */
  public function tx(callable $fn): mixed {
    if ($this->depth) return $fn();
    for ($try = 1; ; $try++) {
      $this->pdo->beginTransaction();
      $this->depth = 1;
      try {
        $r = $fn();
        $this->pdo->commit();
        return $r;
      } catch (\Throwable $e) {
        if ($this->pdo->inTransaction()) $this->pdo->rollBack();
        if ($try < 4 && $e instanceof \PDOException && ($e->errorInfo[1] ?? 0) === 1213) { usleep(random_int(5, 40) * 1000 * $try); continue; }
        throw $e;
      } finally { $this->depth = 0; }
    }
  }
}
function db(): DB { static $db; return $db ??= new DB; }
/** pg_advisory_xact_lock(): $fn runs while nobody else holds $name. Open the transaction inside, so that it ends before the lock does. */
function locked(string $name, callable $fn): mixed {
  if ((int) db()->raw("SELECT GET_LOCK(CONCAT(LEFT(DATABASE(), 30), '.', ?), 15) AS ok", [$name])[0]['ok'] !== 1) throw new \RuntimeException("lock $name is busy");
  try { return $fn(); } finally { db()->raw("SELECT RELEASE_LOCK(CONCAT(LEFT(DATABASE(), 30), '.', ?))", [$name]); }
}
/** True for a violation of the named constraint. */
function violates(\Throwable $e, string $constraint): bool { return $e instanceof \PDOException && str_contains($e->getMessage(), $constraint); }
function uuid(): string { $b = random_bytes(16); $b[6] = chr(ord($b[6]) & 15 | 64); $b[8] = chr(ord($b[8]) & 63 | 128); return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($b), 4)); }
/** For LIKE '%…%' typed by a person. */
function like(string $s): string { return '%' . addcslashes($s, '\\%_') . '%'; }
