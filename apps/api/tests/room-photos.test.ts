import { readdirSync } from "node:fs";
import { PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/app";
import { loadConfig } from "../src/config";
import { processRoomPhoto } from "../src/photos/process";
import { readStoredPhoto } from "../src/photos/store";
import {
  TEST_DATABASE_URL,
  migrateDatabase,
  recreateTestDatabase,
  runSeed,
} from "./setup";

type StaffMember = { id: string; name: string; role: string };
type PhotoBody = {
  photo: {
    id: string;
    caption: string;
    isCover: boolean;
    isActive: boolean;
    roomTypeId: string;
  };
};

async function solidImage(
  format: "jpeg" | "png" | "webp",
  size = 32,
): Promise<Buffer> {
  const image = sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: { r: 180, g: 40, b: 40 },
    },
  });
  if (format === "png") {
    return image.png().toBuffer();
  }
  if (format === "webp") {
    return image.webp().toBuffer();
  }
  return image.jpeg().toBuffer();
}

async function jpegWithGps(): Promise<Buffer> {
  return sharp({
    create: {
      width: 48,
      height: 48,
      channels: 3,
      background: { r: 20, g: 80, b: 160 },
    },
  })
    .jpeg()
    .withExif({
      IFD0: {
        Copyright: "POS-TEST",
        ImageDescription: "room photo fixture",
      },
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "28/1 36/1 0/1",
        GPSLongitudeRef: "E",
        GPSLongitude: "77/1 12/1 0/1",
      },
    })
    .toBuffer();
}

function multipartPayload(input: {
  fields: Record<string, string>;
  filename: string;
  contentType: string;
  bytes: Buffer;
}): { payload: Buffer; contentType: string } {
  const boundary = "----PosRoomPhotoBoundary";
  const chunks: Buffer[] = [];
  for (const [name, value] of Object.entries(input.fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
      ),
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${input.filename}"\r\nContent-Type: ${input.contentType}\r\n\r\n`,
    ),
  );
  chunks.push(input.bytes);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe("room photos", () => {
  const prisma = new PrismaClient({
    datasources: { db: { url: TEST_DATABASE_URL } },
  });
  let app: Awaited<ReturnType<typeof buildApp>>;
  const config = loadConfig();

  beforeAll(async () => {
    recreateTestDatabase();
    migrateDatabase(TEST_DATABASE_URL);
    runSeed(TEST_DATABASE_URL);
    app = await buildApp({ prisma, config });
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

  async function uploadPhoto(input: {
    token: string;
    roomTypeId: string;
    filename: string;
    contentType: string;
    bytes: Buffer;
    caption?: string;
  }) {
    const body = multipartPayload({
      fields: {
        roomTypeId: input.roomTypeId,
        caption: input.caption ?? "Front view",
      },
      filename: input.filename,
      contentType: input.contentType,
      bytes: input.bytes,
    });
    return app.inject({
      method: "POST",
      url: "/manager/room-photos",
      headers: {
        authorization: `Bearer ${input.token}`,
        "content-type": body.contentType,
      },
      payload: body.payload,
    });
  }

  it("rejects a non-image, an oversized file, and a fake jpg extension", async () => {
    const token = await login("manager", "1002");
    const roomType = await prisma.roomType.findFirstOrThrow({
      where: { name: "standard" },
    });

    const gif = Buffer.from("GIF89a-not-allowed");
    const wrongType = await uploadPhoto({
      token,
      roomTypeId: roomType.id,
      filename: "room.gif",
      contentType: "image/gif",
      bytes: gif,
    });
    expect(wrongType.statusCode).toBe(400);

    const oversized = Buffer.concat([
      Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.alloc(8 * 1024 * 1024),
    ]);
    const tooBig = await uploadPhoto({
      token,
      roomTypeId: roomType.id,
      filename: "huge.jpg",
      contentType: "image/jpeg",
      bytes: oversized,
    });
    expect(tooBig.statusCode).toBe(400);

    const fake = await uploadPhoto({
      token,
      roomTypeId: roomType.id,
      filename: "notes.jpg",
      contentType: "image/jpeg",
      bytes: Buffer.from("this is not a photo"),
    });
    expect(fake.statusCode).toBe(400);
  });

  it("accepts a PNG whose filename ends in .jpg because the real type is checked", async () => {
    const token = await login("owner", "1001");
    const roomType = await prisma.roomType.findFirstOrThrow({
      where: { name: "deluxe" },
    });
    const png = await solidImage("png");
    const uploaded = await uploadPhoto({
      token,
      roomTypeId: roomType.id,
      filename: "looks-like.jpg",
      contentType: "image/jpeg",
      bytes: png,
    });
    expect(uploaded.statusCode).toBe(201);
  });

  it("strips EXIF including GPS and stores generated filenames", async () => {
    const token = await login("manager", "1002");
    const roomType = await prisma.roomType.findFirstOrThrow({
      where: { name: "standard" },
    });
    const original = await jpegWithGps();
    const originalMeta = await sharp(original).metadata();
    expect(originalMeta.exif).toBeTruthy();

    const uploaded = await uploadPhoto({
      token,
      roomTypeId: roomType.id,
      filename: "../../guest-room-201.jpg",
      contentType: "image/jpeg",
      bytes: original,
      caption: "Balcony",
    });
    expect(uploaded.statusCode).toBe(201);
    const photoId = (uploaded.json() as PhotoBody).photo.id;

    const stored = await prisma.roomPhoto.findUniqueOrThrow({
      where: { id: photoId },
    });
    expect(stored.storageName).not.toContain("guest-room-201");
    expect(stored.storageName).not.toContain("..");
    expect(stored.storageName).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/i,
    );
    expect(stored.thumbName).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-thumb\.jpg$/i,
    );

    const diskNames = readdirSync(config.uploadDir);
    expect(diskNames).toContain(stored.storageName);
    expect(diskNames.some((name) => name.includes("guest-room-201"))).toBe(
      false,
    );

    const processed = await readStoredPhoto(
      config.uploadDir,
      stored.storageName,
    );
    const processedMeta = await sharp(processed).metadata();
    expect(processedMeta.exif).toBeUndefined();
    expect(processed.includes(Buffer.from("GPS"))).toBe(false);
    expect(processed.includes(Buffer.from("POS-TEST"))).toBe(false);

    const stripped = await processRoomPhoto(original);
    const strippedMeta = await sharp(stripped.display).metadata();
    expect(strippedMeta.exif).toBeUndefined();
    expect(stripped.display.includes(Buffer.from("GPSLatitude"))).toBe(false);
  });

  it("serves photos only with a session and only to guest-view roles", async () => {
    const managerToken = await login("manager", "1002");
    const waiterToken = await login("waiter", "1004");
    const kitchenToken = await login("kitchen", "1005");
    const roomType = await prisma.roomType.findFirstOrThrow({
      where: { name: "standard" },
    });
    const jpeg = await solidImage("jpeg");
    const uploaded = await uploadPhoto({
      token: managerToken,
      roomTypeId: roomType.id,
      filename: "room.jpg",
      contentType: "image/jpeg",
      bytes: jpeg,
    });
    expect(uploaded.statusCode).toBe(201);
    const photoId = (uploaded.json() as PhotoBody).photo.id;

    const anonymous = await app.inject({
      method: "GET",
      url: `/room-photos/${photoId}`,
    });
    expect(anonymous.statusCode).toBe(401);

    const waiter = await app.inject({
      method: "GET",
      url: `/room-photos/${photoId}`,
      headers: { authorization: `Bearer ${waiterToken}` },
    });
    expect(waiter.statusCode).toBe(200);
    expect(waiter.headers["content-type"]).toContain("image/jpeg");

    const kitchen = await app.inject({
      method: "GET",
      url: `/room-photos/${photoId}`,
      headers: { authorization: `Bearer ${kitchenToken}` },
    });
    expect(kitchen.statusCode).toBe(403);
  });

  it("lets only owner and manager manage photos", async () => {
    const waiterToken = await login("waiter", "1004");
    const deskToken = await login("front_desk", "1006");
    const cashierToken = await login("cashier", "1003");
    const roomType = await prisma.roomType.findFirstOrThrow({
      where: { name: "standard" },
    });
    const jpeg = await solidImage("jpeg");

    for (const token of [waiterToken, deskToken, cashierToken]) {
      const denied = await uploadPhoto({
        token,
        roomTypeId: roomType.id,
        filename: "room.jpg",
        contentType: "image/jpeg",
        bytes: jpeg,
      });
      expect(denied.statusCode).toBe(403);
    }

    const managerToken = await login("manager", "1002");
    const uploaded = await uploadPhoto({
      token: managerToken,
      roomTypeId: roomType.id,
      filename: "room.jpg",
      contentType: "image/jpeg",
      bytes: jpeg,
    });
    expect(uploaded.statusCode).toBe(201);
    const photoId = (uploaded.json() as PhotoBody).photo.id;

    const waiterDelete = await app.inject({
      method: "DELETE",
      url: `/manager/room-photos/${photoId}`,
      headers: { authorization: `Bearer ${waiterToken}` },
    });
    expect(waiterDelete.statusCode).toBe(403);

    const deleted = await app.inject({
      method: "DELETE",
      url: `/manager/room-photos/${photoId}`,
      headers: { authorization: `Bearer ${managerToken}` },
    });
    expect(deleted.statusCode).toBe(200);

    const audit = await prisma.auditLog.findFirst({
      where: { action: "room_photo_deleted", entityId: photoId },
    });
    expect(audit).not.toBeNull();
  });
});
