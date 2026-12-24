import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { AppDeps, AuthUser } from "../types.js";
import { requireGuestView, requireManager } from "../plugins/auth.js";
import {
  MAX_PHOTO_BYTES,
  PhotoProcessError,
  processRoomPhoto,
} from "../photos/process.js";
import {
  createStoredPhotoNames,
  deleteStoredPhoto,
  readStoredPhoto,
  writeStoredPhoto,
} from "../photos/store.js";

const idParamsSchema = z.object({ id: z.string().uuid() });

const photoPatchSchema = z.object({
  caption: z.string().trim().max(200).optional(),
  sortOrder: z.number().int().min(0).optional(),
});

const reorderSchema = z.object({
  photoIds: z.array(z.string().uuid()).min(1).max(100),
});

type PhotoRow = {
  id: string;
  roomTypeId: string;
  roomId: string | null;
  caption: string;
  sortOrder: number;
  isCover: boolean;
  isActive: boolean;
  storageName: string;
  thumbName: string;
  mimeType: string;
};

function serializePhoto(photo: PhotoRow) {
  return {
    id: photo.id,
    roomTypeId: photo.roomTypeId,
    roomId: photo.roomId,
    caption: photo.caption,
    sortOrder: photo.sortOrder,
    isCover: photo.isCover,
    isActive: photo.isActive,
  };
}

async function forbidUnlessManager(
  user: AuthUser | null,
  reply: FastifyReply,
): Promise<AuthUser | null> {
  if (!requireManager(user) || !user) {
    await reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

async function readUpload(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<{
  buffer: Buffer;
  roomTypeId: string;
  roomId: string | null;
  caption: string;
} | null> {
  if (!request.isMultipart()) {
    await reply.code(400).send({ error: "Photo upload must be multipart" });
    return null;
  }

  try {
    const fields: Record<string, string> = {};
    let buffer: Buffer | null = null;
    let truncated = false;

    for await (const part of request.parts()) {
      if (part.type === "file") {
        if (buffer) {
          await reply.code(400).send({ error: "Upload one photo at a time" });
          return null;
        }
        buffer = await part.toBuffer();
        truncated = part.file.truncated;
      } else if (typeof part.value === "string") {
        fields[part.fieldname] = part.value;
      }
    }

    if (!buffer) {
      await reply.code(400).send({ error: "Photo file is required" });
      return null;
    }
    if (truncated || buffer.length > MAX_PHOTO_BYTES) {
      await reply.code(400).send({ error: "Photo must be 8 MB or smaller" });
      return null;
    }

    const parsedType = z.string().uuid().safeParse(fields.roomTypeId);
    if (!parsedType.success) {
      await reply.code(400).send({ error: "Invalid room type" });
      return null;
    }
    let roomId: string | null = null;
    if (fields.roomId && fields.roomId.trim() !== "") {
      const parsedRoom = z.string().uuid().safeParse(fields.roomId);
      if (!parsedRoom.success) {
        await reply.code(400).send({ error: "Invalid room" });
        return null;
      }
      roomId = parsedRoom.data;
    }

    return {
      buffer,
      roomTypeId: parsedType.data,
      roomId,
      caption: (fields.caption ?? "").trim().slice(0, 200),
    };
  } catch (error) {
    const code =
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      typeof error.code === "string"
        ? error.code
        : "";
    if (
      code === "FST_REQ_FILE_TOO_LARGE" ||
      code === "FST_FILES_LIMIT" ||
      code === "FST_FIELDS_LIMIT" ||
      code === "FST_PARTS_LIMIT"
    ) {
      await reply.code(400).send({ error: "Photo upload was rejected" });
      return null;
    }
    throw error;
  }
}

export async function registerRoomPhotoRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/manager/room-photos",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const query = z
        .object({
          roomTypeId: z.string().uuid().optional(),
          roomId: z.string().uuid().optional(),
        })
        .safeParse(request.query);
      if (!query.success) {
        return reply.code(400).send({ error: "Invalid photo filter" });
      }

      const photos = await deps.prisma.roomPhoto.findMany({
        where: {
          outletId: user.outletId,
          ...(query.data.roomTypeId ? { roomTypeId: query.data.roomTypeId } : {}),
          ...(query.data.roomId ? { roomId: query.data.roomId } : {}),
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      return { photos: photos.map(serializePhoto) };
    },
  );

  app.post(
    "/manager/room-photos",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }

      const upload = await readUpload(request, reply);
      if (!upload) {
        return;
      }

      const roomType = await deps.prisma.roomType.findFirst({
        where: { id: upload.roomTypeId, outletId: user.outletId },
      });
      if (!roomType) {
        return reply.code(404).send({ error: "Room type not found" });
      }
      if (upload.roomId) {
        const room = await deps.prisma.room.findFirst({
          where: {
            id: upload.roomId,
            outletId: user.outletId,
            roomTypeId: roomType.id,
          },
        });
        if (!room) {
          return reply.code(404).send({ error: "Room not found" });
        }
      }

      let processed;
      try {
        processed = await processRoomPhoto(upload.buffer);
      } catch (error) {
        const message =
          error instanceof PhotoProcessError
            ? error.message
            : "Photo could not be read as an image";
        return reply.code(400).send({ error: message });
      }

      const names = createStoredPhotoNames();
      await writeStoredPhoto(
        deps.config.uploadDir,
        names,
        processed.display,
        processed.thumb,
      );

      try {
        const photo = await deps.prisma.$transaction(async (tx) => {
          const last = await tx.roomPhoto.findFirst({
            where: {
              outletId: user.outletId,
              roomTypeId: roomType.id,
              roomId: upload.roomId,
            },
            orderBy: { sortOrder: "desc" },
          });
          const created = await tx.roomPhoto.create({
            data: {
              outletId: user.outletId,
              roomTypeId: roomType.id,
              roomId: upload.roomId,
              caption: upload.caption,
              sortOrder: (last?.sortOrder ?? -1) + 1,
              isCover: last === null,
              storageName: names.storageName,
              thumbName: names.thumbName,
              mimeType: processed.mimeType,
            },
          });
          await tx.auditLog.create({
            data: {
              outletId: user.outletId,
              actorUserId: user.id,
              action: "room_photo_uploaded",
              entityType: "room_photo",
              entityId: created.id,
              detail: {
                roomTypeId: created.roomTypeId,
                roomId: created.roomId,
                storageName: created.storageName,
              },
            },
          });
          return created;
        });
        return reply.code(201).send({ photo: serializePhoto(photo) });
      } catch (error) {
        await deleteStoredPhoto(deps.config.uploadDir, names);
        throw error;
      }
    },
  );

  app.patch(
    "/manager/room-photos/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      const body = photoPatchSchema.safeParse(request.body);
      if (!params.success || !body.success) {
        return reply.code(400).send({ error: "Invalid photo update" });
      }

      const existing = await deps.prisma.roomPhoto.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Photo not found" });
      }

      const photo = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.roomPhoto.update({
          where: { id: existing.id },
          data: body.data,
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_photo_updated",
            entityType: "room_photo",
            entityId: existing.id,
            detail: {
              oldValue: serializePhoto(existing),
              newValue: serializePhoto(updated),
            },
          },
        });
        return updated;
      });
      return { photo: serializePhoto(photo) };
    },
  );

  app.post(
    "/manager/room-photos/:id/cover",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid photo id" });
      }
      const existing = await deps.prisma.roomPhoto.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Photo not found" });
      }

      const photo = await deps.prisma.$transaction(async (tx) => {
        await tx.roomPhoto.updateMany({
          where: {
            outletId: user.outletId,
            roomTypeId: existing.roomTypeId,
            roomId: existing.roomId,
          },
          data: { isCover: false },
        });
        const updated = await tx.roomPhoto.update({
          where: { id: existing.id },
          data: { isCover: true, isActive: true },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_photo_cover_set",
            entityType: "room_photo",
            entityId: existing.id,
            detail: { roomTypeId: existing.roomTypeId, roomId: existing.roomId },
          },
        });
        return updated;
      });
      return { photo: serializePhoto(photo) };
    },
  );

  app.post(
    "/manager/room-photos/reorder",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = reorderSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid photo order" });
      }

      const photos = await deps.prisma.roomPhoto.findMany({
        where: { outletId: user.outletId, id: { in: body.data.photoIds } },
      });
      if (photos.length !== body.data.photoIds.length) {
        return reply.code(404).send({ error: "Photo not found" });
      }

      await deps.prisma.$transaction(async (tx) => {
        for (const [index, photoId] of body.data.photoIds.entries()) {
          await tx.roomPhoto.update({
            where: { id: photoId },
            data: { sortOrder: index },
          });
        }
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_photos_reordered",
            entityType: "room_photo",
            detail: { photoIds: body.data.photoIds },
          },
        });
      });

      const updated = await deps.prisma.roomPhoto.findMany({
        where: { outletId: user.outletId, id: { in: body.data.photoIds } },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      });
      return { photos: updated.map(serializePhoto) };
    },
  );

  app.post(
    "/manager/room-photos/:id/deactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid photo id" });
      }
      const existing = await deps.prisma.roomPhoto.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Photo not found" });
      }

      const photo = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.roomPhoto.update({
          where: { id: existing.id },
          data: { isActive: false, isCover: false },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_photo_deactivated",
            entityType: "room_photo",
            entityId: existing.id,
            detail: { oldValue: existing.isActive, newValue: false },
          },
        });
        return updated;
      });
      return { photo: serializePhoto(photo) };
    },
  );

  app.post(
    "/manager/room-photos/:id/reactivate",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid photo id" });
      }
      const existing = await deps.prisma.roomPhoto.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Photo not found" });
      }

      const photo = await deps.prisma.$transaction(async (tx) => {
        const updated = await tx.roomPhoto.update({
          where: { id: existing.id },
          data: { isActive: true },
        });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_photo_reactivated",
            entityType: "room_photo",
            entityId: existing.id,
            detail: { oldValue: existing.isActive, newValue: true },
          },
        });
        return updated;
      });
      return { photo: serializePhoto(photo) };
    },
  );

  app.delete(
    "/manager/room-photos/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = await forbidUnlessManager(request.authUser, reply);
      if (!user) {
        return;
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid photo id" });
      }
      const existing = await deps.prisma.roomPhoto.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!existing) {
        return reply.code(404).send({ error: "Photo not found" });
      }

      await deps.prisma.$transaction(async (tx) => {
        await tx.roomPhoto.delete({ where: { id: existing.id } });
        await tx.auditLog.create({
          data: {
            outletId: user.outletId,
            actorUserId: user.id,
            action: "room_photo_deleted",
            entityType: "room_photo",
            entityId: existing.id,
            detail: {
              roomTypeId: existing.roomTypeId,
              roomId: existing.roomId,
              storageName: existing.storageName,
            },
          },
        });
      });
      await deleteStoredPhoto(deps.config.uploadDir, {
        storageName: existing.storageName,
        thumbName: existing.thumbName,
      });
      return { ok: true };
    },
  );

  async function sendPhoto(
    request: FastifyRequest,
    reply: FastifyReply,
    thumb: boolean,
  ) {
    const user = request.authUser;
    if (!user) {
      return reply.code(401).send({ error: "Unauthorized" });
    }
    if (!requireGuestView(user) && !requireManager(user)) {
      return reply.code(403).send({ error: "Forbidden" });
    }
    const params = idParamsSchema.safeParse(request.params);
    if (!params.success) {
      return reply.code(400).send({ error: "Invalid photo id" });
    }

    const photo = await deps.prisma.roomPhoto.findFirst({
      where: { id: params.data.id, outletId: user.outletId },
    });
    if (!photo) {
      return reply.code(404).send({ error: "Photo not found" });
    }
    if (!photo.isActive && !requireManager(user)) {
      return reply.code(404).send({ error: "Photo not found" });
    }

    try {
      const bytes = await readStoredPhoto(
        deps.config.uploadDir,
        thumb ? photo.thumbName : photo.storageName,
      );
      return reply
        .header("Content-Type", photo.mimeType)
        .header("Cache-Control", "private, no-store")
        .send(bytes);
    } catch {
      return reply.code(404).send({ error: "Photo not found" });
    }
  }

  app.get(
    "/room-photos/:id",
    { preHandler: [app.authenticate] },
    async (request, reply) => sendPhoto(request, reply, false),
  );

  app.get(
    "/room-photos/:id/thumb",
    { preHandler: [app.authenticate] },
    async (request, reply) => sendPhoto(request, reply, true),
  );
}
