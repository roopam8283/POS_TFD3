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

## Web

```bash
npm run dev:web
```

Login page: [http://localhost:3000](http://localhost:3000)

Tap a staff name and enter the PIN from the seed output. Managers and owners open menu management. Waiters and cashiers see the read-only menu. The web app proxies `/api/*` to the local API on port 3001.

## Worker

```bash
npm run start:worker
```

The worker prints that it is idle.

## Tests

```bash
npm test
```

Tests use `TEST_DATABASE_URL`, apply migrations on a clean database, run the seed twice, call `GET /health`, and cover PIN login, session expiry, lockout, logout, session revoke, and menu price, audit, and permission checks.
