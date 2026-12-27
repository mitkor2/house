<?php
// php bin/migrate.php: applies php/migrations/*.sql once each. `//` on its own line ends a statement that contains `;`.
namespace HC;
require __DIR__ . '/../src/bootstrap.php';
echo migrate() . " migrations applied\n";
