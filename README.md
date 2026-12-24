# Top Family Dhaba POS

Local monorepo for the outlet POS. PostgreSQL runs on this machine. There is no Docker setup in this step.

## Prerequisites

- Node.js 22+
- PostgreSQL on `localhost:5432`
- A database named `pos_dev` (and `pos_test` for tests)

```bash
createdb pos_dev
createdb pos_test
cp .env.example .env
cp .env.example packages/db/.env
```

Edit both `.env` files so `DATABASE_URL` includes your local PostgreSQL username, for example `postgresql://YOUR_USER@localhost:5432/pos_dev`. Prisma needs the username in the URL.

The API also reads `OUTLET_CODE`, `SESSION_TTL_HOURS`, `PIN_LOCKOUT_ATTEMPTS`, and `PIN_LOCKOUT_MINUTES` from the root `.env`.

Backups also read `BACKUP_KEY` (64 hex characters), `BACKUP_DIR` (default `~/POS_TFD_backups`), `BACKUP_KEEP_DAYS` (default 14), and `BACKUP_HOUR` (default 2, machine local time). Exports read `EXPORT_DIR` (default `~/POS_TFD_exports`).

Install the PostgreSQL client tools on a Mac if `pg_dump` is missing:

```bash
brew install libpq
brew link --force libpq
```

`psql`, `createdb`, `dropdb`, `pg_dump`, and `pg_restore` must be on your `PATH`. The Mac `zip` command is used for exports. No extra npm package is required.

The server should be on a UPS. Leave PostgreSQL `fsync` on (the default). Do not set `fsync = off`.

## Install

```bash
npm install
npm run db:generate
```

## Database

Apply migrations to `pos_dev`:

```bash
npm run db:migrate
```

Create a new migration during development:

```bash
npm run db:migrate:dev
```

Seed one outlet, four zones, sample tables, sample rooms, sample menu items, and one user per role. Safe to run twice:

```bash
npm run seed
```

The seed prints the test PINs at the end.

## API

```bash
npm run dev:api
```

Health check: [http://localhost:3001/health](http://localhost:3001/health)

Staff list: [http://localhost:3001/auth/staff](http://localhost:3001/auth/staff)

Login with `POST /auth/login` and JSON `{ "userId": "<staff id>", "pin": "1003" }`. Send the returned token as `Authorization: Bearer <token>` to `GET /auth/me` and `POST /auth/logout`.

Logged-in reads: `GET /menu?zoneId=<zone id>`, `GET /zones`, `GET /tables`. Manager writes: `GET /manager/menu`, `POST/PATCH /manager/items`, `POST /manager/items/:id/deactivate`, `POST/PATCH /manager/categories`, `POST /manager/categories/:id/deactivate`, `POST /manager/categories/:id/reactivate`. Category names must be unique per outlet. Deactivating a category hides it and its items from new orders and does not delete data.

Tables: managers use `GET/POST /manager/tables`, `POST /manager/tables/bulk`, `PATCH /manager/tables/:id`, and deactivate or reactivate. Bulk add takes `{ "zoneId", "prefix", "from", "to", "seats" }`, for example D1 to D20. Deactivated tables stay out of `GET /tables` and cannot take new orders. A table with an open order cannot be deactivated.

Rooms: managers use `GET/POST/PATCH /manager/room-types` and `GET/POST/PATCH /manager/rooms`. Tax is stored per room type and copied onto rooms of that type. Front desk reads `GET /rooms` and can `POST /rooms/:id/status` only between vacant and cleaning. Occupied is set only by check-in.

Room photos stay on this machine under `UPLOAD_DIR` (default `~/POS_TFD_uploads`). Managers and owners upload JPEG, PNG, or WebP files up to 8 MB through `POST /manager/room-photos`. The API checks the real file type, strips metadata, stores generated filenames, and serves photos only to a logged-in waiter, front desk, manager, or owner. Waiter, front desk, manager, and owner open **Show rooms** for a guest view of tonight’s availability. There are no room reservations in this POS; banquet bookings are separate. Leaving guest mode needs that staff member’s own PIN.

Stays: `GET/POST /stays`, `GET /stays/:id`, `POST /stays/:id/advances`, `/extras`, `/discount`, `/checkout`, `/refunds`, `/credit-notes`, `/print`, `PATCH /stays/:id/dates`. Check-in stores ID type and last four digits only. Room-service orders use `POST /orders` with `roomId` and post to the folio when served. Advances and checkout need an open shift. Discounts, date changes, refunds, and credit notes need manager approval.

Banquet bookings: `GET/POST /bookings`, `GET /bookings/calendar`, `POST /bookings/:id/confirm`, `/cancel`, `/notes`, `/payments`, `/refunds`, `/event-order`, `/print-sheet`, `/print-receipt`. Overlapping hall times are blocked with the outlet banquet buffer. Advances need an open shift. Confirmed date or price changes and advance refunds need manager approval.

Owner staff: `GET /owner/staff`, `POST /owner/staff`, `POST /owner/staff/:id/pin`, `POST /owner/staff/:id/deactivate`, `POST /owner/staff/:id/reactivate`. These writes need the owner's own PIN as `{ "approverUserId": "<owner id>", "managerPin": "1001" }`. New PINs are 4 to 6 digits and cannot be repeated or sequential.

Orders: `POST /orders`, `GET /orders/:id`, `POST /orders/:id/items`, `POST /orders/:id/send`, `POST /orders/:id/serve`, `POST /orders/:id/cancel`, plus transfer, merge, and split.

Billing: `POST /orders/:id/bill`, `POST /orders/:id/discount`, `POST /bills/:id/payments`, `POST /bills/:id/close`, `POST /bills/:id/refunds`. Print bill only queues a `print_jobs` row. Bills print as a zone-aware tax invoice from the owner bill template.

Owner bill template: `GET /owner/bill-template`, `POST /owner/bill-template/preview`, `POST /owner/bill-template/test-print`, `POST /owner/bill-template`, `POST /owner/bill-template/restore`, `POST /owner/bill-series`. Saves need the owner's PIN. Bill series can change only until the first bill of the financial year.

Approvals need `{ "approverUserId": "<manager id>", "managerPin": "1002" }`. Shifts: `POST /shifts/open`, `GET /shifts/current`, `POST /shifts/:id/close`. Day-end: `GET /day-end`, `POST /day-end/close`, `POST /day-end/print`. Audit: `GET /audit-log`.

## Web

```bash
npm run dev:web
```

Login page: [http://localhost:3000](http://localhost:3000)

Tap a staff name and enter the PIN from the seed output. Managers and owners open menu management, including category create, rename, reorder, deactivate, reactivate, and moving items. Managers set tables at [http://localhost:3000/manager/tables](http://localhost:3000/manager/tables) and rooms at [http://localhost:3000/manager/rooms](http://localhost:3000/manager/rooms). Room photos are at [http://localhost:3000/manager/room-photos](http://localhost:3000/manager/room-photos). Owners set guest-view options at [http://localhost:3000/owner/guest-view](http://localhost:3000/owner/guest-view). Banquet bookings are at [http://localhost:3000/bookings](http://localhost:3000/bookings), with a manager report at [http://localhost:3000/manager/bookings-report](http://localhost:3000/manager/bookings-report). Front desk opens [http://localhost:3000/rooms](http://localhost:3000/rooms) for the room board, check-in, and guest folios. Owners manage staff and PINs at [http://localhost:3000/manager/staff](http://localhost:3000/manager/staff) and the bill template at [http://localhost:3000/owner/bill-template](http://localhost:3000/owner/bill-template). Waiters and cashiers open the table map. Stall orders use [http://localhost:3000/stall](http://localhost:3000/stall). Generate a bill from the order screen. Cashiers take payment on the bill screen after opening a shift at [http://localhost:3000/shift](http://localhost:3000/shift). Managers close the day at [http://localhost:3000/manager/day-end](http://localhost:3000/manager/day-end) and view the audit log at [http://localhost:3000/manager/audit](http://localhost:3000/manager/audit). The web app proxies `/api/*` to the local API on port 3001.

For LAN devices in development, `allowedDevOrigins` already allows `192.168.*.*`. Restart `npm run dev:web` after pulling that change, then open `http://<this-mac-lan-ip>:3000`.

For LAN use of a production build, build once, then start the API, web app, and worker in separate terminals:

```bash
npm run build
npm run start:api
npm run start:web
npm run start:worker
```

`start:api` keeps the API on `127.0.0.1:3001`. `start:web` serves the web app on `0.0.0.0:3000`. `start:worker` runs print jobs and the backup schedule. Open `http://<this-mac-lan-ip>:3000` from the tablets. Tablets talk only to the web app, which proxies `/api` to the local API. Do not bind the API to the LAN.

## Backup and restore

Create a key once and put it in the root `.env`:

```bash
openssl rand -hex 32
```

Write a backup of the live database:

```bash
npm run backup
```

Restore that file into a new empty database. This refuses `pos_dev` and any database that already exists:

```bash
npm run restore -- ~/POS_TFD_backups/YOUR_FILE.dump.gz.enc pos_restore
```

The worker runs the same backup when the local hour equals `BACKUP_HOUR`:

```bash
npm run start:worker
```

## Export

Managers and owners create an export from [http://localhost:3000/manager/exports](http://localhost:3000/manager/exports) with manager PIN `1002`. CSV columns are listed in `docs/export-format.md`.

```bash
curl -sS -X POST http://127.0.0.1:3001/exports \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"from":"2026-12-01","to":"2026-12-31","types":["sales","payments"],"format":"csv","managerPin":"1002"}'
```

## Worker

```bash
npm run start:worker
```

The worker polls queued print jobs and sends ESC/POS to each printer over TCP port 9100. It also waits until `BACKUP_HOUR` and then runs the backup command.

To test a real printer, set its IP on the matching `printers` row, for example:

```bash
psql -d pos_dev -c "UPDATE printers SET ip_address = '192.168.1.50', port = 9100 WHERE station = 'counter';"
```

Then queue a bill print from the bill screen, or send a KOT, and watch the worker.

## Tests

```bash
npm test
```

Tests use `TEST_DATABASE_URL`, apply migrations on a clean database, run the seed twice, call `GET /health`, and cover PIN login, owner staff and PIN resets, menu rules, menu categories, table and room master data, banquet bookings, room stays and folios, room photos, the guest room view, orders, billing, bill templates, bill numbers, manager approvals, shifts, day-end close, KOT rendering, print retries, reprints, the cash drawer, encrypted backup restore, interrupted billing transactions, and exports.
