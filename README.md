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

Seed one outlet, four zones, sample tables, sample menu items, and one user per role. Safe to run twice:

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

Logged-in reads: `GET /menu?zoneId=<zone id>`, `GET /zones`, `GET /tables`. Manager writes: `GET /manager/menu`, `POST/PATCH /manager/items`, `POST /manager/items/:id/deactivate`.

Orders: `POST /orders`, `GET /orders/:id`, `POST /orders/:id/items`, `POST /orders/:id/send`, `POST /orders/:id/serve`, `POST /orders/:id/cancel`, plus transfer, merge, and split.

Billing: `POST /orders/:id/bill`, `POST /orders/:id/discount`, `POST /bills/:id/payments`, `POST /bills/:id/close`, `POST /bills/:id/refunds`. Print bill only queues a `print_jobs` row.

## Web

```bash
npm run dev:web
```

Login page: [http://localhost:3000](http://localhost:3000)

Tap a staff name and enter the PIN from the seed output. Managers and owners open menu management. Waiters and cashiers open the table map. Stall orders use [http://localhost:3000/stall](http://localhost:3000/stall). Generate a bill from the order screen. Cashiers take payment on the bill screen. The web app proxies `/api/*` to the local API on port 3001.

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

The worker waits until `BACKUP_HOUR` and then runs the backup command.

## Tests

```bash
npm test
```

Tests use `TEST_DATABASE_URL`, apply migrations on a clean database, run the seed twice, call `GET /health`, and cover PIN login, menu, orders, billing, encrypted backup restore, interrupted billing transactions, and exports.
