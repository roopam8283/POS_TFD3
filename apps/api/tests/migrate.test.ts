import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
} from "./setup";

const EXPECTED_TABLES = [
  "outlets",
  "zones",
  "users",
  "sessions",
  "menu_categories",
  "menu_items",
  "menu_item_zones",
  "tables",
  "orders",
  "order_items",
  "kots",
  "bills",
  "bill_sequences",
  "payments",
  "refunds",
  "printers",
  "print_jobs",
  "outbox_events",
  "audit_log",
  "shifts",
  "business_days",
  "backup_runs",
  "exports",
];

describe("migration", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });

  beforeAll(() => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("runs on a clean test database", async () => {
    const rows = await prisma.$queryRaw<Array<{ tablename: string }>>`
      SELECT tablename FROM pg_tables WHERE schemaname = 'public'
    `;
    const tables = rows.map((row) => row.tablename);
    for (const table of EXPECTED_TABLES) {
      expect(tables).toContain(table);
    }
  });
});
