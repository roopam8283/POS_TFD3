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

Approvals need `{ "approverUserId": "<manager id>", "managerPin": "1002" }`. Shifts: `POST /shifts/open`, `GET /shifts/current`, `POST /shifts/:id/close`. Day-end: `GET /day-end`, `POST /day-end/close`, `POST /day-end/print`. Audit: `GET /audit-log`.

## Web

```bash
npm run dev:web
```

Login page: [http://localhost:3000](http://localhost:3000)

Tap a staff name and enter the PIN from the seed output. Managers and owners open menu management. Waiters and cashiers open the table map. Stall orders use [http://localhost:3000/stall](http://localhost:3000/stall). Generate a bill from the order screen. Cashiers take payment on the bill screen after opening a shift at [http://localhost:3000/shift](http://localhost:3000/shift). Managers close the day at [http://localhost:3000/manager/day-end](http://localhost:3000/manager/day-end) and view the audit log at [http://localhost:3000/manager/audit](http://localhost:3000/manager/audit). The web app proxies `/api/*` to the local API on port 3001.

## Worker

```bash
npm run start:worker
```

The worker polls queued print jobs and sends ESC/POS to each printer over TCP port 9100.

To test a real printer, set its IP on the matching `printers` row, for example:

```bash
psql -d pos_dev -c "UPDATE printers SET ip_address = '192.168.1.50', port = 9100 WHERE station = 'counter';"
```

Then queue a bill print from the bill screen, or send a KOT, and watch the worker.

## Tests

```bash
npm test
```

Tests use `TEST_DATABASE_URL`, apply migrations on a clean database, run the seed twice, call `GET /health`, and cover PIN login, menu rules, orders, billing, manager approvals, shifts, day-end close, KOT rendering, print retries, reprints, and the cash drawer.
