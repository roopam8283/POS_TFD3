import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import {
  availabilityBadge,
  countFreeTonight,
  isRoomFreeTonight,
} from "../src/rooms/availability";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };
type GuestCatalog = {
  settings: {
    guestShowRoomNumbers: boolean;
    guestIdleMinutes: number;
  };
  roomTypes: Array<{
    id: string;
    name: string;
    description: string;
    amenities: string[];
    maxGuests: number;
    price: { minPaise: number; maxPaise: number; includesTax: boolean } | null;
    availability: {
      badge: string;
      freeCount: number | null;
    } | null;
    roomNumbers: string[];
    photos: Array<{ id: string; caption: string }>;
  }>;
};

describe("guest room view", () => {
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
    const staff = (response.json() as { staff: StaffMember[] }).staff;
    const member = staff.find((row) => row.role === role);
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

  it("counts only vacant active rooms with no in-house stay", () => {
    expect(
      isRoomFreeTonight({
        isActive: true,
        status: "vacant",
        hasActiveStay: false,
      }),
    ).toBe(true);
    expect(
      isRoomFreeTonight({
        isActive: true,
        status: "occupied",
        hasActiveStay: true,
      }),
    ).toBe(false);
    expect(
      isRoomFreeTonight({
        isActive: true,
        status: "cleaning",
        hasActiveStay: false,
      }),
    ).toBe(false);
    expect(
      isRoomFreeTonight({
        isActive: true,
        status: "out_of_service",
        hasActiveStay: false,
      }),
    ).toBe(false);
    expect(
      isRoomFreeTonight({
        isActive: false,
        status: "vacant",
        hasActiveStay: false,
      }),
    ).toBe(false);
    expect(
      isRoomFreeTonight({
        isActive: true,
        status: "vacant",
        hasActiveStay: true,
      }),
    ).toBe(false);

    expect(
      countFreeTonight([
        { isActive: true, status: "vacant", hasActiveStay: false },
        { isActive: true, status: "occupied", hasActiveStay: true },
        { isActive: true, status: "cleaning", hasActiveStay: false },
        { isActive: true, status: "out_of_service", hasActiveStay: false },
        { isActive: false, status: "vacant", hasActiveStay: false },
      ]),
    ).toBe(1);
    expect(availabilityBadge(0)).toBe("fully_booked");
    expect(availabilityBadge(2)).toBe("few_left");
    expect(availabilityBadge(3)).toBe("available");
  });

  it("returns tonight availability for vacant, occupied, cleaning, out of service, and inactive rooms", async () => {
    const managerToken = await login("manager", "1002");
    const deskToken = await login("front_desk", "1006");
    const standard = await prisma.roomType.findFirstOrThrow({
      where: { name: "standard" },
    });

    const occupied = await prisma.room.create({
      data: {
        outletId: standard.outletId,
        roomTypeId: standard.id,
        number: "211",
        floor: "2",
        bedCount: 2,
        tariffPaise: 250000,
        taxRateBps: standard.taxRateBps,
        status: "vacant",
      },
    });
    await prisma.room.create({
      data: {
        outletId: standard.outletId,
        roomTypeId: standard.id,
        number: "212",
        floor: "2",
        bedCount: 2,
        tariffPaise: 250000,
        taxRateBps: standard.taxRateBps,
        status: "cleaning",
      },
    });
    await prisma.room.create({
      data: {
        outletId: standard.outletId,
        roomTypeId: standard.id,
        number: "213",
        floor: "2",
        bedCount: 2,
        tariffPaise: 250000,
        taxRateBps: standard.taxRateBps,
        status: "out_of_service",
      },
    });
    await prisma.room.create({
      data: {
        outletId: standard.outletId,
        roomTypeId: standard.id,
        number: "214",
        floor: "2",
        bedCount: 2,
        tariffPaise: 250000,
        taxRateBps: standard.taxRateBps,
        status: "vacant",
        isActive: false,
      },
    });
    await prisma.room.create({
      data: {
        outletId: standard.outletId,
        roomTypeId: standard.id,
        number: "215",
        floor: "2",
        bedCount: 2,
        tariffPaise: 250000,
        taxRateBps: standard.taxRateBps,
        status: "vacant",
      },
    });

    const checkIn = await app.inject({
      method: "POST",
      url: "/stays",
      headers: { authorization: `Bearer ${deskToken}` },
      payload: {
        roomId: occupied.id,
        guestName: "Hidden Guest",
        guestPhone: "9999999999",
        idType: "aadhaar",
        idLastFour: "2222",
        guestCount: 1,
        expectedCheckOutDate: "2026-12-25",
        tariffPaise: occupied.tariffPaise,
      },
    });
    expect(checkIn.statusCode).toBe(201);

    const waiterToken = await login("waiter", "1004");
    const response = await app.inject({
      method: "GET",
      url: "/guest-rooms",
      headers: { authorization: `Bearer ${waiterToken}` },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as GuestCatalog;
    const standardView = body.roomTypes.find((row) => row.name === "standard");
    expect(standardView).toBeTruthy();
    // Seeded 201 is vacant, plus 215 vacant. Occupied, cleaning, out of service, inactive do not count.
    expect(standardView?.availability?.freeCount).toBe(2);
    expect(standardView?.availability?.badge).toBe("few_left");
    expect(standardView?.roomNumbers).toEqual([]);

    const managerCatalog = await app.inject({
      method: "GET",
      url: "/guest-rooms",
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(managerCatalog.statusCode).toBe(200);
  });

  it("returns no guest, staff, or bill data", async () => {
    const token = await login("front_desk", "1006");
    const response = await app.inject({
      method: "GET",
      url: "/guest-rooms",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.statusCode).toBe(200);
    const raw = response.body;
    expect(raw).not.toContain("Hidden Guest");
    expect(raw).not.toContain("guestName");
    expect(raw).not.toContain("9999999999");
    expect(raw).not.toContain("idLastFour");
    expect(raw).not.toContain("staffCode");
    expect(raw).not.toContain("Waiter");
    expect(raw).not.toContain("Front Desk");
    expect(raw).not.toContain("billNumber");
    expect(raw).not.toContain("orderNumber");
    expect(raw).not.toContain("folio");
    expect(raw).not.toContain("stayId");
    const body = response.json() as GuestCatalog;
    expect(body.roomTypes.every((row) => row.roomNumbers.length === 0)).toBe(
      true,
    );
  });

  it("shows a price range when active rooms of one type have different tariffs", async () => {
    const token = await login("owner", "1001");
    const deluxe = await prisma.roomType.findFirstOrThrow({
      where: { name: "deluxe" },
    });
    await prisma.room.create({
      data: {
        outletId: deluxe.outletId,
        roomTypeId: deluxe.id,
        number: "221",
        floor: "2",
        bedCount: 2,
        tariffPaise: 450000,
        taxRateBps: deluxe.taxRateBps,
        status: "vacant",
      },
    });

    const response = await app.inject({
      method: "GET",
      url: "/guest-rooms",
      headers: { authorization: `Bearer ${token}` },
    });
    const deluxeView = (response.json() as GuestCatalog).roomTypes.find(
      (row) => row.name === "deluxe",
    );
    expect(deluxeView?.price?.minPaise).toBe(400000);
    expect(deluxeView?.price?.maxPaise).toBe(450000);
  });

  it("blocks cashier and kitchen from the guest catalog", async () => {
    const cashier = await login("cashier", "1003");
    const kitchen = await login("kitchen", "1005");
    for (const token of [cashier, kitchen]) {
      const response = await app.inject({
        method: "GET",
        url: "/guest-rooms",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(403);
    }
  });

  it("requires the current staff member's own PIN to leave guest mode", async () => {
    const waiter = await staffByRole("waiter");
    const token = await login("waiter", "1004");

    const wrong = await app.inject({
      method: "POST",
      url: "/guest-mode/unlock",
      headers: { authorization: `Bearer ${token}` },
      payload: { pin: "1002" },
    });
    expect(wrong.statusCode).toBe(401);

    const otherStaffPin = await app.inject({
      method: "POST",
      url: "/guest-mode/unlock",
      headers: { authorization: `Bearer ${token}` },
      payload: { pin: "1001" },
    });
    expect(otherStaffPin.statusCode).toBe(401);

    const ok = await app.inject({
      method: "POST",
      url: "/guest-mode/unlock",
      headers: { authorization: `Bearer ${token}` },
      payload: { pin: "1004" },
    });
    expect(ok.statusCode).toBe(200);
    expect(waiter.role).toBe("waiter");
  });

  it("lets only the owner change guest view settings", async () => {
    const manager = await login("manager", "1002");
    const owner = await login("owner", "1001");

    const managerPatch = await app.inject({
      method: "PATCH",
      url: "/owner/guest-view-settings",
      headers: { authorization: `Bearer ${manager}` },
      payload: { guestShowPrice: false },
    });
    expect(managerPatch.statusCode).toBe(403);

    const ownerPatch = await app.inject({
      method: "PATCH",
      url: "/owner/guest-view-settings",
      headers: { authorization: `Bearer ${owner}` },
      payload: {
        guestShowRoomNumbers: false,
        guestNotice: "Check-in 12 noon, check-out 11 am",
        guestPhone: "0135-000000",
        guestIdleMinutes: 10,
      },
    });
    expect(ownerPatch.statusCode).toBe(200);
  });
});
