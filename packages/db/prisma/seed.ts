import { PrismaClient, UserRole } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

const OUTLET_CODE = "tfd-1";

const TEST_USERS: Array<{
  name: string;
  staffCode: string;
  role: UserRole;
  pin: string;
}> = [
  { name: "Owner", staffCode: "OWN001", role: "owner", pin: "1001" },
  { name: "Manager", staffCode: "MGR001", role: "manager", pin: "1002" },
  { name: "Cashier", staffCode: "CSH001", role: "cashier", pin: "1003" },
  { name: "Waiter", staffCode: "WTR001", role: "waiter", pin: "1004" },
  { name: "Kitchen", staffCode: "KIT001", role: "kitchen", pin: "1005" },
  { name: "Front Desk", staffCode: "FDK001", role: "front_desk", pin: "1006" },
];

const ZONES = [
  { name: "Ground dining", code: "ground_dining" },
  { name: "Outdoor stall", code: "outdoor_stall" },
  { name: "Banquet", code: "banquet" },
  { name: "Rooms", code: "rooms" },
];

const TABLES: Array<{ zone: string; name: string }> = [
  { zone: "ground_dining", name: "T1" },
  { zone: "ground_dining", name: "T2" },
  { zone: "ground_dining", name: "T3" },
  { zone: "ground_dining", name: "T4" },
  { zone: "outdoor_stall", name: "Counter" },
  { zone: "banquet", name: "Hall" },
  { zone: "rooms", name: "201" },
  { zone: "rooms", name: "202" },
];

const CATEGORIES = [
  { name: "Main course", sortOrder: 1 },
  { name: "Breads", sortOrder: 2 },
  { name: "Stall", sortOrder: 3 },
  { name: "Banquet", sortOrder: 4 },
];

const MENU_ITEMS = [
  {
    name: "Dal Tadka",
    category: "Main course",
    pricePaise: 18000,
    taxRateBps: 500,
    kitchenStation: "main_kitchen",
    zones: ["ground_dining", "banquet", "rooms"],
  },
  {
    name: "Butter Chicken",
    category: "Main course",
    pricePaise: 32000,
    taxRateBps: 500,
    kitchenStation: "main_kitchen",
    zones: ["ground_dining", "banquet", "rooms"],
  },
  {
    name: "Tandoori Roti",
    category: "Breads",
    pricePaise: 2500,
    taxRateBps: 500,
    kitchenStation: "main_kitchen",
    zones: ["ground_dining", "banquet", "rooms"],
  },
  {
    name: "Masala Chai",
    category: "Stall",
    pricePaise: 2000,
    taxRateBps: 500,
    kitchenStation: "chaat",
    zones: ["outdoor_stall"],
  },
  {
    name: "Samosa",
    category: "Stall",
    pricePaise: 3000,
    taxRateBps: 500,
    kitchenStation: "chaat",
    zones: ["outdoor_stall"],
  },
  {
    name: "Golgappa",
    category: "Stall",
    pricePaise: 4000,
    taxRateBps: 500,
    kitchenStation: "chaat",
    zones: ["outdoor_stall"],
  },
  {
    name: "Veg Banquet Plate",
    category: "Banquet",
    pricePaise: 45000,
    taxRateBps: 500,
    kitchenStation: "banquet_prep",
    zones: ["banquet"],
  },
  {
    name: "Banquet package",
    category: "Banquet",
    pricePaise: 0,
    taxRateBps: 500,
    kitchenStation: "banquet_prep",
    zones: ["banquet"],
  },
  {
    name: "Room night",
    category: "Banquet",
    pricePaise: 0,
    taxRateBps: 1200,
    kitchenStation: "main_kitchen",
    zones: ["rooms"],
  },
  {
    name: "Room extra",
    category: "Banquet",
    pricePaise: 0,
    taxRateBps: 1800,
    kitchenStation: "main_kitchen",
    zones: ["rooms"],
  },
];

/** Load the sample outlet data. Safe to run more than once. */
async function seed(): Promise<void> {
  const outlet = await prisma.outlet.upsert({
    where: { code: OUTLET_CODE },
    update: {
      name: "Top Family Dhaba",
      address: "Haryana, India",
      pricesIncludeTax: false,
      roundToWholeRupee: true,
      taxPartAName: "CGST",
      taxPartBName: "SGST",
      banquetBufferMinutes: 30,
      paperWidthChars: 42,
    },
    create: {
      name: "Top Family Dhaba",
      code: OUTLET_CODE,
      address: "Haryana, India",
      pricesIncludeTax: false,
      roundToWholeRupee: true,
      taxPartAName: "CGST",
      taxPartBName: "SGST",
      banquetBufferMinutes: 30,
      paperWidthChars: 42,
    },
  });

  const zones = new Map<string, string>();
  for (const zone of ZONES) {
    const row = await prisma.zone.upsert({
      where: { outletId_code: { outletId: outlet.id, code: zone.code } },
      update: { name: zone.name },
      create: { outletId: outlet.id, name: zone.name, code: zone.code },
    });
    zones.set(zone.code, row.id);
  }

  for (const table of TABLES) {
    const zoneId = zones.get(table.zone);
    if (!zoneId) {
      throw new Error(`Missing zone ${table.zone}`);
    }
    await prisma.table.upsert({
      where: {
        outletId_zoneId_name: {
          outletId: outlet.id,
          zoneId,
          name: table.name,
        },
      },
      update: { seats: 4, isActive: true },
      create: {
        outletId: outlet.id,
        zoneId,
        name: table.name,
        seats: 4,
        isActive: true,
      },
    });
  }

  const ROOM_TYPES = [
    { name: "standard", taxRateBps: 1200 },
    { name: "deluxe", taxRateBps: 1800 },
  ];
  const roomTypes = new Map<string, { id: string; taxRateBps: number }>();
  for (const roomType of ROOM_TYPES) {
    const row = await prisma.roomType.upsert({
      where: { outletId_name: { outletId: outlet.id, name: roomType.name } },
      update: { taxRateBps: roomType.taxRateBps },
      create: {
        outletId: outlet.id,
        name: roomType.name,
        taxRateBps: roomType.taxRateBps,
      },
    });
    roomTypes.set(roomType.name, { id: row.id, taxRateBps: row.taxRateBps });
  }

  const ROOMS = [
    {
      number: "201",
      floor: "2",
      type: "standard",
      bedCount: 2,
      tariffPaise: 250000,
    },
    {
      number: "202",
      floor: "2",
      type: "deluxe",
      bedCount: 2,
      tariffPaise: 400000,
    },
  ];
  for (const room of ROOMS) {
    const roomType = roomTypes.get(room.type);
    if (!roomType) {
      throw new Error(`Missing room type ${room.type}`);
    }
    await prisma.room.upsert({
      where: {
        outletId_number: { outletId: outlet.id, number: room.number },
      },
      update: {
        floor: room.floor,
        roomTypeId: roomType.id,
        bedCount: room.bedCount,
        tariffPaise: room.tariffPaise,
        taxRateBps: roomType.taxRateBps,
        isActive: true,
      },
      create: {
        outletId: outlet.id,
        roomTypeId: roomType.id,
        number: room.number,
        floor: room.floor,
        bedCount: room.bedCount,
        tariffPaise: room.tariffPaise,
        taxRateBps: roomType.taxRateBps,
        status: "vacant",
        isActive: true,
      },
    });
  }

  const categories = new Map<string, string>();
  for (const category of CATEGORIES) {
    const row = await prisma.menuCategory.upsert({
      where: { outletId_name: { outletId: outlet.id, name: category.name } },
      update: { sortOrder: category.sortOrder, isActive: true },
      create: {
        outletId: outlet.id,
        name: category.name,
        sortOrder: category.sortOrder,
      },
    });
    categories.set(category.name, row.id);
  }

  for (const item of MENU_ITEMS) {
    const categoryId = categories.get(item.category);
    if (!categoryId) {
      throw new Error(`Missing category ${item.category}`);
    }
    const row = await prisma.menuItem.upsert({
      where: { outletId_name: { outletId: outlet.id, name: item.name } },
      update: {
        categoryId,
        pricePaise: item.pricePaise,
        taxRateBps: item.taxRateBps,
        kitchenStation: item.kitchenStation,
        isActive: true,
        isSoldOut: false,
      },
      create: {
        outletId: outlet.id,
        categoryId,
        name: item.name,
        pricePaise: item.pricePaise,
        taxRateBps: item.taxRateBps,
        kitchenStation: item.kitchenStation,
      },
    });

    for (const zoneCode of item.zones) {
      const zoneId = zones.get(zoneCode);
      if (!zoneId) {
        throw new Error(`Missing zone ${zoneCode}`);
      }
      await prisma.menuItemZone.upsert({
        where: {
          menuItemId_zoneId: { menuItemId: row.id, zoneId },
        },
        update: {},
        create: {
          outletId: outlet.id,
          menuItemId: row.id,
          zoneId,
        },
      });
    }
  }

  const PRINTERS = [
    { name: "Kitchen printer", station: "main_kitchen" },
    { name: "Stall printer", station: "chaat" },
    { name: "Counter bill printer", station: "counter" },
    { name: "Banquet printer", station: "banquet_prep" },
  ];

  for (const printer of PRINTERS) {
    await prisma.printer.upsert({
      where: {
        outletId_station: { outletId: outlet.id, station: printer.station },
      },
      update: { name: printer.name, isActive: true },
      create: {
        outletId: outlet.id,
        name: printer.name,
        station: printer.station,
        connectionType: "network",
        ipAddress: "127.0.0.1",
        port: 9100,
        paperWidthMm: 80,
      },
    });
  }

  for (const user of TEST_USERS) {
    const pinHash = await bcrypt.hash(user.pin, 10);
    await prisma.user.upsert({
      where: {
        outletId_staffCode: { outletId: outlet.id, staffCode: user.staffCode },
      },
      update: {
        name: user.name,
        role: user.role,
        pinHash,
        isActive: true,
        failedPinAttempts: 0,
        lockedUntil: null,
      },
      create: {
        outletId: outlet.id,
        name: user.name,
        staffCode: user.staffCode,
        role: user.role,
        pinHash,
      },
    });
  }

  const owner = await prisma.user.findFirst({
    where: { outletId: outlet.id, role: "owner" },
  });
  const existingTemplate = await prisma.billTemplate.findUnique({
    where: { outletId: outlet.id },
  });
  if (!existingTemplate) {
    const snapshot = {
      title: "Tax Invoice",
      businessName: outlet.name,
      addressLines: outlet.address ? [outlet.address] : [],
      phones: outlet.phone,
      gstin: outlet.gstin,
      fssai: outlet.fssai,
      footerText: "",
      signatoryLine: "Auth. Signatory",
      toggles: {
        serialColumn: true,
        guestName: true,
        waiter: true,
        table: true,
        taxBreakup: true,
        paymentLines: true,
        signatory: true,
        hsnSac: false,
      },
      style: {
        nameBoxed: true,
        nameSize: "double",
        totalSize: "double",
        dividerChar: "-",
        currencyMode: "rs",
        nameAsRaster: false,
        copies: 1,
        paperWidthChars: 42,
        roomNightsMode: "per_night",
      },
      zoneOverrides: {
        outdoor_stall: {
          toggles: {
            serialColumn: false,
            guestName: false,
            waiter: false,
            table: false,
            signatory: false,
          },
          copies: 1,
        },
      },
    };
    const version = await prisma.billTemplateVersion.create({
      data: {
        outletId: outlet.id,
        versionNumber: 1,
        snapshot,
        createdByUserId: owner?.id,
      },
    });
    const template = await prisma.billTemplate.create({
      data: { outletId: outlet.id, currentVersionId: version.id },
    });
    await prisma.billTemplateVersion.update({
      where: { id: version.id },
      data: { templateId: template.id },
    });
  }

  console.log("Seed complete.");
  console.log("Test PINs:");
  for (const user of TEST_USERS) {
    console.log(`  ${user.role}: ${user.pin} (${user.staffCode})`);
  }
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
