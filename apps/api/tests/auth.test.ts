import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { hashPin } from "../src/auth/pin";
import { loadConfig } from "../src/config";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

describe("PIN login", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
    runSeed(TEST_DATABASE_URL);
    app = await buildApp({ prisma, config: loadConfig() });
  });

  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  async function staffByRole(role: string): Promise<StaffMember> {
    const response = await app.inject({ method: "GET", url: "/auth/staff" });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { staff: StaffMember[] };
    const member = body.staff.find((row) => row.role === role);
    if (!member) {
      throw new Error(`Missing staff role ${role}`);
    }
    return member;
  }

  async function login(role: string, pin: string) {
    const member = await staffByRole(role);
    return app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: member.id, pin },
    });
  }

  it("lists only active staff", async () => {
    const waiter = await prisma.user.findFirstOrThrow({
      where: { role: "waiter" },
    });
    await prisma.user.update({
      where: { id: waiter.id },
      data: { isActive: false },
    });

    const response = await app.inject({ method: "GET", url: "/auth/staff" });
    const body = response.json() as { staff: StaffMember[] };
    expect(body.staff.some((row) => row.id === waiter.id)).toBe(false);
    expect(body.staff.every((row) => row.name && row.role)).toBe(true);

    await prisma.user.update({
      where: { id: waiter.id },
      data: { isActive: true },
    });
  });

  it("logs in and stores only a hash of the session token", async () => {
    const response = await login("cashier", "1003");
    expect(response.statusCode).toBe(200);
    const body = response.json() as {
      token: string;
      user: { name: string; role: string };
    };
    expect(body.token.length).toBeGreaterThan(20);
    expect(body.user.role).toBe("cashier");

    const stored = await prisma.session.findMany();
    expect(stored.some((row) => row.tokenHash === body.token)).toBe(false);
    expect(stored.some((row) => row.tokenHash === hashToken(body.token))).toBe(
      true,
    );
  });

  it("returns the current user and rejects the token after logout", async () => {
    const loginResponse = await login("waiter", "1004");
    const token = (loginResponse.json() as { token: string }).token;

    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
    expect((me.json() as { user: { role: string } }).user.role).toBe("waiter");

    const logout = await app.inject({
      method: "POST",
      url: "/auth/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode).toBe(200);

    const afterLogout = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(afterLogout.statusCode).toBe(401);
  });

  it("rejects a session older than 12 hours", async () => {
    const loginResponse = await login("kitchen", "1005");
    const token = (loginResponse.json() as { token: string }).token;

    await prisma.session.updateMany({
      where: { tokenHash: hashToken(token) },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });

    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(401);
  });

  it("locks a user after 5 wrong PINs and logs the failure", async () => {
    const frontDesk = await staffByRole("front_desk");

    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { userId: frontDesk.id, pin: "0000" },
      });
      expect(response.statusCode).toBe(401);
    }

    const fifth = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: frontDesk.id, pin: "0000" },
    });
    expect(fifth.statusCode).toBe(423);

    const sixth = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: frontDesk.id, pin: "1006" },
    });
    expect(sixth.statusCode).toBe(423);

    const failures = await prisma.auditLog.findMany({
      where: { action: "login_failed", entityId: frontDesk.id },
    });
    expect(failures.length).toBeGreaterThanOrEqual(5);
    expect(JSON.stringify(failures)).not.toContain("0000");
  });

  it("ends sessions when a manager deactivates a user", async () => {
    const managerLogin = await login("manager", "1002");
    const managerToken = (managerLogin.json() as { token: string }).token;
    const kitchenLogin = await login("kitchen", "1005");
    const kitchenToken = (kitchenLogin.json() as { token: string }).token;
    const kitchen = await staffByRole("kitchen");

    const deactivate = await app.inject({
      method: "POST",
      url: `/users/${kitchen.id}/deactivate`,
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(deactivate.statusCode).toBe(200);

    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${kitchenToken}` },
    });
    expect(me.statusCode).toBe(401);

    await prisma.user.update({
      where: { id: kitchen.id },
      data: { isActive: true },
    });
  });

  it("ends sessions when a manager resets a PIN", async () => {
    const managerLogin = await login("manager", "1002");
    const managerToken = (managerLogin.json() as { token: string }).token;
    const kitchenLogin = await login("kitchen", "1005");
    const kitchenToken = (kitchenLogin.json() as { token: string }).token;
    const kitchen = await staffByRole("kitchen");

    const reset = await app.inject({
      method: "POST",
      url: `/users/${kitchen.id}/pin`,
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { pin: "1005" },
    });
    expect(reset.statusCode).toBe(200);

    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${kitchenToken}` },
    });
    expect(me.statusCode).toBe(401);
  });

  it("protects owner accounts and the last active owner", async () => {
    const managerLogin = await login("manager", "1002");
    const managerToken = (managerLogin.json() as { token: string }).token;
    const ownerLogin = await login("owner", "1001");
    const ownerToken = (ownerLogin.json() as { token: string }).token;
    const owner = await staffByRole("owner");
    const manager = await staffByRole("manager");

    const deactivateOwner = await app.inject({
      method: "POST",
      url: `/users/${owner.id}/deactivate`,
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(deactivateOwner.statusCode).toBe(403);

    const resetOwner = await app.inject({
      method: "POST",
      url: `/users/${owner.id}/pin`,
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { pin: "1001" },
    });
    expect(resetOwner.statusCode).toBe(403);

    const otherManager = await prisma.user.create({
      data: {
        outletId: (
          await prisma.user.findUniqueOrThrow({ where: { id: manager.id } })
        ).outletId,
        name: "Second Manager",
        staffCode: "MGR002",
        role: "manager",
        pinHash: await hashPin("2002"),
      },
    });
    const resetManager = await app.inject({
      method: "POST",
      url: `/users/${otherManager.id}/pin`,
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { pin: "2002" },
    });
    expect(resetManager.statusCode).toBe(403);

    const lastOwner = await app.inject({
      method: "POST",
      url: `/users/${owner.id}/deactivate`,
      headers: { authorization: `Bearer ${ownerToken}` },
    });
    expect(lastOwner.statusCode).toBe(409);
    const stillActive = await prisma.user.findUniqueOrThrow({
      where: { id: owner.id },
    });
    expect(stillActive.isActive).toBe(true);
  });

  it("rejects a trivial PIN on manager reset", async () => {
    const managerLogin = await login("manager", "1002");
    const managerToken = (managerLogin.json() as { token: string }).token;
    const kitchen = await staffByRole("kitchen");

    const reset = await app.inject({
      method: "POST",
      url: `/users/${kitchen.id}/pin`,
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { pin: "1234" },
    });
    expect(reset.statusCode).toBe(400);
  });

  it("rejects a PIN shorter than 4 digits", async () => {
    const cashier = await staffByRole("cashier");
    const response = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: cashier.id, pin: "123" },
    });
    expect(response.statusCode).toBe(400);
  });

  it("counts overlapping wrong PINs with one atomic lockout update", async () => {
    const kitchen = await staffByRole("kitchen");
    await prisma.user.update({
      where: { id: kitchen.id },
      data: { failedPinAttempts: 3, lockedUntil: null },
    });

    const [first, second] = await Promise.all([
      app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { userId: kitchen.id, pin: "0000" },
      }),
      app.inject({
        method: "POST",
        url: "/auth/login",
        payload: { userId: kitchen.id, pin: "0000" },
      }),
    ]);

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: kitchen.id },
    });
    expect(stored.failedPinAttempts).toBe(5);
    expect(stored.lockedUntil).not.toBeNull();
    expect([first.statusCode, second.statusCode]).toContain(423);

    await prisma.user.update({
      where: { id: kitchen.id },
      data: { failedPinAttempts: 0, lockedUntil: null },
    });
  });

  it("rate limits login by IP and by account", async () => {
    const limited = await buildApp({
      prisma,
      config: {
        ...loadConfig(),
        loginRateLimitIpMax: 3,
        loginRateLimitAccountMax: 2,
      },
    });
    const cashier = await staffByRole("cashier");
    const waiter = await staffByRole("waiter");

    try {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const response = await limited.inject({
          method: "POST",
          url: "/auth/login",
          payload: { userId: cashier.id, pin: "9999" },
        });
        expect(response.statusCode).toBe(401);
      }
      const accountLimited = await limited.inject({
        method: "POST",
        url: "/auth/login",
        payload: { userId: cashier.id, pin: "9999" },
      });
      expect(accountLimited.statusCode).toBe(429);

      const ipLimited = await limited.inject({
        method: "POST",
        url: "/auth/login",
        payload: { userId: waiter.id, pin: "9999" },
      });
      expect(ipLimited.statusCode).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it("does not block 10 different staff logging in within a minute", async () => {
    const defaults = await buildApp({ prisma, config: loadConfig() });
    const outletId = (
      await prisma.user.findFirstOrThrow({ where: { role: "owner" } })
    ).outletId;
    const staff: Array<{ id: string; pin: string }> = [];

    try {
      for (let index = 0; index < 10; index += 1) {
        const pin = `30${String(index).padStart(2, "0")}`;
        const user = await prisma.user.create({
          data: {
            outletId,
            name: `Rate Staff ${index}`,
            staffCode: `RTE${String(index).padStart(3, "0")}`,
            role: "waiter",
            pinHash: await hashPin(pin),
          },
        });
        staff.push({ id: user.id, pin });
      }

      for (const member of staff) {
        const response = await defaults.inject({
          method: "POST",
          url: "/auth/login",
          payload: { userId: member.id, pin: member.pin },
        });
        expect(response.statusCode).toBe(200);
      }
    } finally {
      const ids = staff.map((member) => member.id);
      await prisma.session.deleteMany({ where: { userId: { in: ids } } });
      await prisma.user.deleteMany({ where: { id: { in: ids } } });
      await defaults.close();
    }
  });
});
