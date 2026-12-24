import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };
type RoomBody = {
  room: {
    id: string;
    number: string;
    taxRateBps: number;
    status: string;
    isActive: boolean;
  };
};

describe("room master data", () => {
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

  async function login(role: string, pin: string): Promise<string> {
    const staffResponse = await app.inject({ method: "GET", url: "/auth/staff" });
    const staff = (staffResponse.json() as { staff: StaffMember[] }).staff;
    const member = staff.find((row) => row.role === role);
    if (!member) {
      throw new Error(`Missing staff role ${role}`);
    }
    const response = await app.inject({
      method: "POST",
      url: "/auth/login",
      payload: { userId: member.id, pin },
    });
    expect(response.statusCode).toBe(200);
    return (response.json() as { token: string }).token;
  }

  it("copies room-type tax onto rooms and updates them when the type tax changes", async () => {
    const token = await login("manager", "1002");
    const roomType = await prisma.roomType.findFirstOrThrow({
      where: { name: "standard" },
    });

    const created = await app.inject({
      method: "POST",
      url: "/manager/rooms",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        number: "305",
        floor: "3",
        roomTypeId: roomType.id,
        bedCount: 2,
        tariffPaise: 275000,
      },
    });
    expect(created.statusCode).toBe(201);
    expect((created.json() as RoomBody).room.taxRateBps).toBe(roomType.taxRateBps);

    const patched = await app.inject({
      method: "PATCH",
      url: `/manager/room-types/${roomType.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { taxRateBps: 1500 },
    });
    expect(patched.statusCode).toBe(200);

    const updated = await prisma.room.findFirstOrThrow({
      where: { number: "305" },
    });
    expect(updated.taxRateBps).toBe(1500);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "room_type_updated", entityId: roomType.id },
    });
    expect(audit).not.toBeNull();
  });

  it("lets front desk switch only between vacant and cleaning", async () => {
    const token = await login("front_desk", "1006");
    const room = await prisma.room.findFirstOrThrow({ where: { number: "201" } });

    const cleaning = await app.inject({
      method: "POST",
      url: `/rooms/${room.id}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "cleaning" },
    });
    expect(cleaning.statusCode).toBe(200);
    expect((cleaning.json() as RoomBody).room.status).toBe("cleaning");

    const occupied = await app.inject({
      method: "POST",
      url: `/rooms/${room.id}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "occupied" },
    });
    expect(occupied.statusCode).toBe(409);

    const vacant = await app.inject({
      method: "POST",
      url: `/rooms/${room.id}/status`,
      headers: { authorization: `Bearer ${token}` },
      payload: { status: "vacant" },
    });
    expect(vacant.statusCode).toBe(200);
  });

  it("blocks deactivating an occupied room", async () => {
    const managerToken = await login("manager", "1002");
    const deskToken = await login("front_desk", "1006");
    const room = await prisma.room.findFirstOrThrow({ where: { number: "202" } });

    const occupied = await app.inject({
      method: "POST",
      url: `/rooms/${room.id}/status`,
      headers: { authorization: `Bearer ${managerToken}` },
      payload: { status: "occupied" },
    });
    expect(occupied.statusCode).toBe(409);

    const checkIn = await app.inject({
      method: "POST",
      url: "/stays",
      headers: { authorization: `Bearer ${deskToken}` },
      payload: {
        roomId: room.id,
        guestName: "Occupied Guest",
        guestPhone: "9999999999",
        idType: "aadhaar",
        idLastFour: "1111",
        guestCount: 1,
        expectedCheckOutDate: "2026-12-25",
        tariffPaise: room.tariffPaise,
      },
    });
    expect(checkIn.statusCode).toBe(201);

    const blocked = await app.inject({
      method: "POST",
      url: `/manager/rooms/${room.id}/deactivate`,
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(blocked.statusCode).toBe(409);
  });

  it("keeps room writes inside the outlet", async () => {
    const token = await login("manager", "1002");
    const other = await prisma.outlet.create({
      data: { name: "Other", code: "other-rooms" },
    });
    const foreignType = await prisma.roomType.create({
      data: { outletId: other.id, name: "suite", taxRateBps: 1800 },
    });
    const foreignRoom = await prisma.room.create({
      data: {
        outletId: other.id,
        roomTypeId: foreignType.id,
        number: "901",
        floor: "9",
        bedCount: 1,
        tariffPaise: 100000,
        taxRateBps: 1800,
      },
    });

    const patch = await app.inject({
      method: "PATCH",
      url: `/manager/rooms/${foreignRoom.id}`,
      headers: { authorization: `Bearer ${token}` },
      payload: { floor: "8" },
    });
    expect(patch.statusCode).toBe(404);
  });
});
