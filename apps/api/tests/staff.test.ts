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
type OwnerStaffMember = StaffMember & { isActive: boolean; staffCode: string };

describe("owner staff and PINs", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
    runSeed(TEST_DATABASE_URL);
    app = await buildApp({
      prisma,
      config: {
        ...loadConfig(),
        approvalRateLimitAccountMax: 100,
        approvalRateLimitIpMax: 200,
      },
    });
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

  async function login(role: string, pin: string): Promise<string> {
    const member = await staffByRole(role);
    const response = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: member.id, pin },
    });
    expect(response.statusCode).toBe(200);
    return (response.json() as { token: string }).token;
  }

  async function ownerApproval() {
    const owner = await staffByRole("owner");
    return { approverUserId: owner.id, managerPin: "1001" };
  }

  it("lists active and inactive staff for the owner", async () => {
    const token = await login("owner", "1001");
    const waiter = await staffByRole("waiter");
    await prisma.user.update({
      where: { id: waiter.id },
      data: { isActive: false },
    });

    const response = await app.inject({
      method: "GET",
      url: "/owner/staff",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { staff: OwnerStaffMember[] };
    const listed = body.staff.find((row) => row.id === waiter.id);
    expect(listed).toMatchObject({
      name: waiter.name,
      role: "waiter",
      isActive: false,
    });
    expect(listed?.staffCode).toBeTruthy();
    expect(body.staff.some((row) => row.role === "owner" && row.isActive)).toBe(
      true,
    );

    await prisma.user.update({
      where: { id: waiter.id },
      data: { isActive: true },
    });
  });

  it("blocks managers, waiters, and anonymous callers from owner staff routes", async () => {
    const managerToken = await login("manager", "1002");
    const waiterToken = await login("waiter", "1004");
    const waiter = await staffByRole("waiter");

    const managerList = await app.inject({
      method: "GET",
      url: "/owner/staff",
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(managerList.statusCode).toBe(403);

    const waiterList = await app.inject({
      method: "GET",
      url: "/owner/staff",
      headers: { authorization: `Bearer ${waiterToken}` },
    });
    expect(waiterList.statusCode).toBe(403);

    const anonymous = await app.inject({
      method: "GET",
      url: "/owner/staff",
    });
    expect(anonymous.statusCode).toBe(401);

    const managerReset = await app.inject({
      method: "POST",
      url: `/owner/staff/${waiter.id}/pin`,
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { pin: "2580", ...(await ownerApproval()) },
    });
    expect(managerReset.statusCode).toBe(403);
  });

  it("rejects an owner PIN reset without a correct owner PIN", async () => {
    const token = await login("owner", "1001");
    const waiter = await staffByRole("waiter");
    const owner = await staffByRole("owner");

    const missing = await app.inject({
      method: "POST",
      url: `/owner/staff/${waiter.id}/pin`,
      headers: { authorization: `Bearer ${token}` },
      payload: { pin: "2580" },
    });
    expect(missing.statusCode).toBe(400);

    const wrongPin = await app.inject({
      method: "POST",
      url: `/owner/staff/${waiter.id}/pin`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        pin: "2580",
        approverUserId: owner.id,
        managerPin: "9999",
      },
    });
    expect(wrongPin.statusCode).toBe(403);

    const manager = await staffByRole("manager");
    const otherApprover = await app.inject({
      method: "POST",
      url: `/owner/staff/${waiter.id}/pin`,
      headers: { authorization: `Bearer ${token}` },
      payload: {
        pin: "2580",
        approverUserId: manager.id,
        managerPin: "1002",
      },
    });
    expect(otherApprover.statusCode).toBe(403);
  });

  it("resets a PIN, writes audit without the PIN, ends sessions, and clears lockout", async () => {
    const token = await login("owner", "1001");
    const outletId = (
      await prisma.user.findFirstOrThrow({ where: { role: "owner" } })
    ).outletId;
    const staff = await prisma.user.create({
      data: {
        outletId,
        name: "Reset Target",
        staffCode: "WTR900",
        role: "waiter",
        pinHash: await hashPin("2580"),
        failedPinAttempts: 5,
        lockedUntil: new Date(Date.now() + 5 * 60 * 1000),
      },
    });
    const staffLogin = await prisma.session.create({
      data: {
        outletId,
        userId: staff.id,
        tokenHash: "reset-target-session",
        expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      },
    });

    const reset = await app.inject({
      method: "POST",
      url: `/owner/staff/${staff.id}/pin`,
      headers: { authorization: `Bearer ${token}` },
      payload: { pin: "3691", ...(await ownerApproval()) },
    });
    expect(reset.statusCode).toBe(200);
    expect(JSON.stringify(reset.json())).not.toContain("3691");
    expect(reset.json()).toEqual({ ok: true });

    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: staff.id },
    });
    expect(stored.failedPinAttempts).toBe(0);
    expect(stored.lockedUntil).toBeNull();
    expect(
      await prisma.session.findUnique({ where: { id: staffLogin.id } }),
    ).toBeNull();

    const audit = await prisma.auditLog.findFirst({
      where: { action: "staff_pin_reset", entityId: staff.id },
      orderBy: { createdAt: "desc" },
    });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).not.toContain("3691");
    expect(JSON.stringify(audit?.detail ?? {})).not.toContain("pinHash");

    const loginAfter = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: staff.id, pin: "3691" },
    });
    expect(loginAfter.statusCode).toBe(200);
  });

  it("rejects short, long, repeated, and sequential PINs", async () => {
    const token = await login("owner", "1001");
    const waiter = await staffByRole("waiter");
    const approval = await ownerApproval();

    for (const pin of ["123", "1234567", "0000", "1234", "1111", "4321"]) {
      const response = await app.inject({
        method: "POST",
        url: `/owner/staff/${waiter.id}/pin`,
        headers: { authorization: `Bearer ${token}` },
        payload: { pin, ...approval },
      });
      expect(response.statusCode).toBe(400);
    }
  });

  it("lets the owner add staff without returning the PIN", async () => {
    const token = await login("owner", "1001");
    const approval = await ownerApproval();

    const first = await app.inject({
      method: "POST",
      url: "/owner/staff",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: "New Waiter",
        role: "waiter",
        pin: "2580",
        ...approval,
      },
    });
    expect(first.statusCode).toBe(201);
    const firstBody = first.json() as { user: OwnerStaffMember };
    expect(firstBody.user).toMatchObject({
      name: "New Waiter",
      role: "waiter",
      isActive: true,
    });
    expect(firstBody.user.staffCode).toMatch(/^WTR\d+$/);
    expect(JSON.stringify(firstBody)).not.toContain("2580");

    const second = await app.inject({
      method: "POST",
      url: "/owner/staff",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: "Second Waiter",
        role: "waiter",
        pin: "3691",
        ...approval,
      },
    });
    expect(second.statusCode).toBe(201);
    const secondBody = second.json() as { user: OwnerStaffMember };
    expect(secondBody.user.staffCode).not.toBe(firstBody.user.staffCode);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "staff_create", entityId: firstBody.user.id },
    });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).not.toContain("2580");

    const loginNew = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: firstBody.user.id, pin: "2580" },
    });
    expect(loginNew.statusCode).toBe(200);
  });

  it("lets the owner deactivate and reactivate staff", async () => {
    const token = await login("owner", "1001");
    const approval = await ownerApproval();
    const created = await app.inject({
      method: "POST",
      url: "/owner/staff",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: "Temp Kitchen",
        role: "kitchen",
        pin: "2580",
        ...approval,
      },
    });
    const staff = (created.json() as { user: OwnerStaffMember }).user;
    const staffLogin = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: staff.id, pin: "2580" },
    });
    const staffToken = (staffLogin.json() as { token: string }).token;

    const deactivated = await app.inject({
      method: "POST",
      url: `/owner/staff/${staff.id}/deactivate`,
      headers: { authorization: `Bearer ${token}` },
      payload: approval,
    });
    expect(deactivated.statusCode).toBe(200);
    const me = await app.inject({
      method: "GET",
      url: "/auth/me",
      headers: { authorization: `Bearer ${staffToken}` },
    });
    expect(me.statusCode).toBe(401);
    const inactive = await prisma.user.findUniqueOrThrow({
      where: { id: staff.id },
    });
    expect(inactive.isActive).toBe(false);

    const deactivateAudit = await prisma.auditLog.findFirst({
      where: { action: "staff_deactivate", entityId: staff.id },
    });
    expect(deactivateAudit).not.toBeNull();

    const reactivated = await app.inject({
      method: "POST",
      url: `/owner/staff/${staff.id}/reactivate`,
      headers: { authorization: `Bearer ${token}` },
      payload: approval,
    });
    expect(reactivated.statusCode).toBe(200);
    const active = await prisma.user.findUniqueOrThrow({
      where: { id: staff.id },
    });
    expect(active.isActive).toBe(true);

    const reactivateAudit = await prisma.auditLog.findFirst({
      where: { action: "staff_reactivate", entityId: staff.id },
    });
    expect(reactivateAudit).not.toBeNull();
  });

  it("does not deactivate the last active owner", async () => {
    const token = await login("owner", "1001");
    const owner = await staffByRole("owner");
    const response = await app.inject({
      method: "POST",
      url: `/owner/staff/${owner.id}/deactivate`,
      headers: { authorization: `Bearer ${token}` },
      payload: await ownerApproval(),
    });
    expect(response.statusCode).toBe(409);
    const stillActive = await prisma.user.findUniqueOrThrow({
      where: { id: owner.id },
    });
    expect(stillActive.isActive).toBe(true);
  });
});
