# House Check platform

Bookings, on-site inspection, second-person review and branded reports for pre-purchase home inspections.
Spec: `docs/PROMPT.md`. Owner's answers and defaults: `DECISIONS.md` (they win over the spec). Questionnaire: `checklist.json`.

## Commands
- `npm run setup` one-command install; `npm run dev`; `npm run worker` (PDF, messages, reminders)
- `npm run typecheck`, `npm run lint`, `npm test` (pure logic), `npm run test:integration` (own `_test` database), `npm run e2e -- --trace off`
- `npm run db:migrate -- --name x` new migration, `npm run db:seed`
- Env per process: `DATABASE_URL`, `PORT`, `NEXT_DIST_DIR`, `APP_URL`, `LOCAL_STORAGE_DIR` let several copies run side by side.

## Structure
- `src/domain` pure logic, no I/O: units, phone, pricing, time, labels, workflow, checklist (types, zod, visibility), rules, report snapshot type
- `src/server` server only: env, db, auth, settings, storage, messaging, queue, workflow/transition, audit, errors
- Two addresses, one app: `APP_URL` for the team, `SITE_URL` for clients (`domain/hosts.ts`, `server/addresses.ts`: `siteLink`, `staffLink`)
- `src/app` routes: `/` site, `/admin` (opens `/admin/requests`), `/engineer`, `/review/[id]`, `/z/[token]` request tracking, `/r/[token]` report
- `src/components/ui` primitives; `src/components/staff-shell.tsx` header for signed-in screens
- `php/` the same server in PHP and MariaDB for shared hosting, `web/` its browser bundle; read `docs/PHP.md`. A change in `src/server` or `src/domain` needs its PHP twin; check with `npm run test:php`
- `worker` queue consumer; `prisma` schema, migrations, seed

## Rules that must not be broken
- Only an approved report reaches a client. Only an admin reviews, returns and approves, also an inspection of their own (D52): checked in `domain/workflow.ts` and by a DB trigger.
- Internal money (`feeCents`, `engineerFeeCents`, `partnerDiscountCents`, `discountCents`) and internal notes are admin only. Always use explicit Prisma `select`; never pass whole rows to client components, e-mails or reports.
- A broker, agency or consultant gets a report only through a link the client shares.
- Nothing is invented in a report. Unchecked is printed as unchecked, never as fine.
- The engineer decides severity; the system suggests. A railing below the norm stays red.
- Never write „сертифициран“, „гарантираме“, „патентован“. Every report carries `NOT_A_CERTIFICATE`.
- Lengths are integer mm, areas integer dm2, money integer cents. No float comparisons.
- Time is stored in UTC and shown in Europe/Sofia. Currency is euro.
- Never invent prices, norms, names, reviews, certificates or contacts.
- UI is Bulgarian (formal „Вие“, short sentences, no emoji). Code, DB names and commits are English.

## Conventions
- Validate every server input with zod. Server actions: `action(async () => …)`; route handlers: `handle(…)` and `assertSameOrigin(req)` when they change state.
- Start every page with `requirePage(role)`, every action/handler with `requireUser(role)`, then check ownership. Someone else's record answers 404.
- `requests.status` changes only through `transition()`. Jobs are enqueued after commit and carry ids only.
- Log ids only, never names, phones, e-mails, addresses or tokens.
- Touch targets at least 48 px; severity always has its word next to the colour.
