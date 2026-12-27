# The hosting copy (PHP + MariaDB)

SuperHosting shared hosting has PHP 8.5 and MariaDB 10.11, but no Node.js and no PostgreSQL. `php/` is the server of House Check for that hosting.
The screens are not written twice: `web/build.mjs` bundles the same `src/app` pages and components for the browser, and PHP sends them data.

## How a request runs
1. `php/public/index.php` → `HC\dispatch()` (`php/src/core/router.php`).
2. **Pages** `php/src/pages/*.php`: each file returns `['/admin/requests/[id]' => function (array $params, array $query): array {...}]`. It checks the role first
   (`requirePage('admin')`) and returns everything the TSX page asks `@/server/*` for: `['auth/session.requirePage' => $user, 'requests/detail.loadRequest' => $r, 'settings.getSetting(contactPhone)' => ...]`.
   Key = `<module path>.<function>`, or with the first argument in brackets when a page calls one function several times. Dates stay dates, so TSX gets the same types as from Prisma.
   `throw new Redirect('/x')` and `throw new PageNotFound` replace `redirect()` / `notFound()`. Send only the fields the page uses: everything sent is visible in the page source.
3. **Actions** `php/src/actions/*.php`: `['admin/requests/[id]/actions.cancelRequestAction' => fn(array $input) => action(fn() => ...)]`. The key is the path under `src/app` plus the function name.
   The runtime sends the same arguments; a form arrives as `HC\FormData`. `revalidatePath` = `refresh()`. Origin is checked in `run_action()`.
4. **Routes** `php/src/routes/*.php`: `['GET /r/[token]/pdf' => fn(array $p): Response => ...]` for files and JSON APIs. State-changing ones call `assert_same_origin()`.

## Rules for the PHP code
- One PHP file per TypeScript module, same function names, same argument order: `src/server/requests/calls.ts` → `php/src/server/requests/calls.php`, namespace `HC\server\requests\calls`; `-` becomes `_` in namespaces only.
  A `tx`/`db` argument is dropped (one connection; `db()->tx()` nests). An options object stays one associative array (exceptions: `transition()`, `audit()` have plain arguments).
- Helpers live in `php/src/core`: `db()` (typed rows with Prisma's camelCase names), `V` (small zod), `AppError`, `Invalid`, `Redirect`, `Response`, `req()`, `enqueue()`, `now()`, `ms()`, `json_enc()`, `obj()` for maps that may be empty, `arr()` to read them, `js_trim()`, `js_len()`.
- PHP 8.3 syntax (runs on 8.3 and 8.5). Warnings are exceptions. Use `===`, `mb_*` and `/u`. Money and lengths stay integers.
- Database: collation is binary (`utf8mb4_nopad_bin`), so for search and sorting by name write `COLLATE utf8mb4_unicode_ci`. Isolation is READ COMMITTED. `violates($e, 'name')` works for unique keys and our triggers.
  Migration files are `php/migrations/NNN_name.sql`; after a change of `prisma/schema.prisma` run `npm run php:schema` and write the new file by hand. Foreign keys do not fire triggers.
- The rules in CLAUDE.md hold here too: internal money only for admins, explicit columns, status only through `transition()`, ids only in logs, second person approves, unchecked stays unchecked.

## Checking
- `npm run test:php [file]`: the existing unit and integration tests, with every `@/domain/*` and `@/server/*` function answered by PHP (`vitest.php.config.ts`, `tests/php/bridge.ts`). `domain/*` calls are synchronous.
  Database checks in the tests go through a Prisma client for MariaDB. A test that mocks the inside of the Node server is excluded there and has a twin in `tests/php/`.
- `bash scripts/php-dev.sh 3300 --fresh`: the whole application on http://localhost:3300. End-to-end: `E2E_NO_SERVER=1 APP_URL_E2E=http://localhost:3300 npx playwright test --trace off`.
- `node scripts/php-run.mjs [port] tests/e2e/seed-x.ts`: runs a TypeScript script against a running copy; its bridge listens on the port + 1000.
- `php -l` and `npm run typecheck`, `npm run lint`.

## First installation
`php php/bin/migrate.php`, then `php php/bin/seed.php` (packages, prices, questionnaire, recommendations; never overwrites; `--demo` adds demo people and is refused on https), then `php php/bin/admin.php <e-mail> <name>`: prints a temporary password once.

## On the hosting
- `bash scripts/php-release.sh` builds `.data/release/app.zip` (unpacked next to `config.php`, outside every web folder) and `public.zip` (unpacked in the web folder of both addresses, each with an `app.php` that returns the path of `php/`).
- Needs PHP 8.3+ with imagick or gd, intl, mbstring, zip, pdo_mysql, sodium/argon2 and InnoDB. `storage/`, `log/`, `tmp/` next to `config.php` must be writable.
- Cron, every 5 minutes: `php <path>/php/bin/cron.php` with a PHP 8.3+ binary.
- `web/site-parts.mjs` draws the data-free parts of the public pages at build time.
