<?php
// php bin/seed.php [--demo]: packages, prices, questionnaire and recommendations that are missing. Edits stay as they are.
// --demo adds invented accounts with a public password: only for a development copy.
namespace HC;
require __DIR__ . '/../src/bootstrap.php';
if (PHP_SAPI !== 'cli') exit;
server\seed\base\seedBase();
if (in_array('--demo', $argv, true)) {
  if (str_starts_with(cfg()['app_url'], 'https://')) { fwrite(STDERR, "--demo is refused: this is not a development copy\n"); exit(1); }
  server\seed\demo\seedDemoUsers();
}
echo "seeded\n";
