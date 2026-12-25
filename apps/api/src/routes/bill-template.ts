import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import {
  parseTemplateSnapshot,
  renderBillSlip,
  sampleBillInput,
  type BillTemplateSnapshot,
} from "@pos/worker";
import type { AppDeps, AuthUser } from "../types.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
} from "../approvals/approve.js";
import { approvalFields } from "../approvals/body.js";
import { financialYearLabel } from "../billing/financial-year.js";
import {
  parseZonePrefixes,
  seriesLocked,
  seriesStatus,
} from "../billing/bill-number.js";
import { ensureDefaultTemplate } from "../print/template-store.js";
import { writeOutbox } from "../orders/outbox.js";

const ZONE_CODES = [
  "ground_dining",
  "outdoor_stall",
  "banquet",
  "rooms",
] as const;

const previewSchema = z.object({
  zoneCode: z.enum(ZONE_CODES),
  snapshot: z.unknown().optional(),
});

const saveSchema = z.object({
  snapshot: z.unknown(),
  phone: z
    .string()
    .trim()
    .regex(/^$|^\d{10}$/)
    .optional(),
  gstin: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .refine((value) => value === "" || /^[0-9A-Z]{15}$/.test(value))
    .optional(),
  fssai: z
    .string()
    .trim()
    .regex(/^$|^\d{14}$/)
    .optional(),
  paperWidthChars: z.union([z.literal(42), z.literal(48)]).optional(),
  ...approvalFields,
});

const seriesSchema = z.object({
  mode: z.enum(["shared", "per_zone"]),
  prefix: z.string().trim().max(12),
  startNumber: z.number().int().positive(),
  zonePrefixes: z.record(z.string(), z.string().trim().max(12)).optional(),
  ...approvalFields,
});

const restoreSchema = z.object({
  versionId: z.string().uuid(),
  ...approvalFields,
});

function requireOwner(
  user: AuthUser | null,
  reply: FastifyReply,
): AuthUser | null {
  if (!user || user.role !== "owner") {
    void reply.code(403).send({ error: "Forbidden" });
    return null;
  }
  return user;
}

async function approveOwner(
  deps: AppDeps,
  actor: AuthUser,
  approval: { approverUserId: string; managerPin: string },
  action: string,
  reply: FastifyReply,
) {
  if (approval.approverUserId !== actor.id) {
    await reply.code(403).send({ error: "Owner PIN required" });
    return null;
  }
  try {
    const approved = await verifyApproval(deps.prisma, deps.config, actor, {
      approverUserId: approval.approverUserId,
      managerPin: approval.managerPin,
      action,
    });
    if (approved.role !== "owner") {
      await reply.code(403).send({ error: "Owner PIN required" });
      return null;
    }
    return approved;
  } catch (error) {
    if (error instanceof ApprovalError) {
      await reply.code(error.statusCode).send({ error: error.message });
      return null;
    }
    throw error;
  }
}

function previewInput(
  snapshot: BillTemplateSnapshot,
  zoneCode: (typeof ZONE_CODES)[number],
) {
  const sample = sampleBillInput(zoneCode);
  return { ...sample, template: snapshot };
}

export async function registerBillTemplateRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/owner/bill-template",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const current = await ensureDefaultTemplate(
        deps.prisma,
        user.outletId,
        user.id,
      );
      const versions = await deps.prisma.billTemplateVersion.findMany({
        where: { outletId: user.outletId },
        orderBy: { versionNumber: "desc" },
        include: { createdBy: { select: { name: true } } },
      });
      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      return {
        snapshot: current.snapshot,
        versionId: current.id,
        versions: versions.map((version) => ({
          id: version.id,
          versionNumber: version.versionNumber,
          createdAt: version.createdAt.toISOString(),
          createdByName: version.createdBy?.name ?? null,
        })),
        outlet: {
          name: outlet.name,
          address: outlet.address,
          phone: outlet.phone,
          gstin: outlet.gstin,
          fssai: outlet.fssai,
          paperWidthChars: outlet.paperWidthChars,
        },
        series: await seriesStatus(deps.prisma, user.outletId),
      };
    },
  );

  app.post(
    "/owner/bill-template/preview",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = previewSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid preview" });
      }
      const current = await ensureDefaultTemplate(
        deps.prisma,
        user.outletId,
        user.id,
      );
      const snapshot = body.data.snapshot
        ? parseTemplateSnapshot(body.data.snapshot)
        : current.snapshot;
      const slip = renderBillSlip(previewInput(snapshot, body.data.zoneCode));
      return { text: slip.text, document: slip.document };
    },
  );

  app.post(
    "/owner/bill-template/test-print",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = previewSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid test print" });
      }
      const current = await ensureDefaultTemplate(
        deps.prisma,
        user.outletId,
        user.id,
      );
      const snapshot = body.data.snapshot
        ? parseTemplateSnapshot(body.data.snapshot)
        : current.snapshot;
      const slip = renderBillSlip(previewInput(snapshot, body.data.zoneCode));
      const printer = await deps.prisma.printer.findFirst({
        where: { outletId: user.outletId, station: "counter", isActive: true },
      });
      const job = await deps.prisma.printJob.create({
        data: {
          outletId: user.outletId,
          printerId: printer?.id,
          jobType: "bill",
          payload: { testBill: true, zoneCode: body.data.zoneCode },
          renderedText: slip.text,
          renderDocument: slip.document,
          printerTarget: printer?.ipAddress,
          templateVersionId: current.id,
          zoneCode: body.data.zoneCode,
          status: "queued",
        },
      });
      await writeOutbox(deps.prisma, user.outletId, "print_job_queued", {
        printJobId: job.id,
        testBill: true,
      });
      return { printJob: { id: job.id, status: job.status }, text: slip.text };
    },
  );

  app.post(
    "/owner/bill-template",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = saveSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid template" });
      }
      const approved = await approveOwner(
        deps,
        user,
        body.data,
        "bill_template_save",
        reply,
      );
      if (!approved) {
        return;
      }
      const snapshot = parseTemplateSnapshot(body.data.snapshot);
      const saved = await deps.prisma.$transaction(async (tx) => {
        const current = await ensureDefaultTemplate(tx, user.outletId, user.id);
        const last = await tx.billTemplateVersion.findFirst({
          where: { outletId: user.outletId },
          orderBy: { versionNumber: "desc" },
        });
        const template = await tx.billTemplate.findUniqueOrThrow({
          where: { outletId: user.outletId },
        });
        const version = await tx.billTemplateVersion.create({
          data: {
            outletId: user.outletId,
            templateId: template.id,
            versionNumber: (last?.versionNumber ?? 0) + 1,
            snapshot,
            createdByUserId: user.id,
          },
        });
        await tx.billTemplate.update({
          where: { id: template.id },
          data: { currentVersionId: version.id },
        });
        await tx.outlet.update({
          where: { id: user.outletId },
          data: {
            name: snapshot.businessName,
            address: snapshot.addressLines.join("\n"),
            phone: body.data.phone ?? snapshot.phones,
            gstin: body.data.gstin ?? snapshot.gstin,
            fssai: body.data.fssai ?? snapshot.fssai,
            paperWidthChars:
              body.data.paperWidthChars ?? snapshot.style.paperWidthChars,
          },
        });
        await recordApproval(tx, user, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "bill_template_save",
          reason: "Owner saved bill template",
          entityType: "bill_template",
          entityId: template.id,
          oldValues: { versionId: current.id },
          newValues: { versionId: version.id, versionNumber: version.versionNumber },
        });
        return version;
      });
      return { versionId: saved.id, versionNumber: saved.versionNumber };
    },
  );

  app.post(
    "/owner/bill-template/restore",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = restoreSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid restore" });
      }
      const approved = await approveOwner(
        deps,
        user,
        body.data,
        "bill_template_restore",
        reply,
      );
      if (!approved) {
        return;
      }
      const source = await deps.prisma.billTemplateVersion.findFirst({
        where: { id: body.data.versionId, outletId: user.outletId },
      });
      if (!source) {
        return reply.code(404).send({ error: "Template version not found" });
      }
      const saved = await deps.prisma.$transaction(async (tx) => {
        await ensureDefaultTemplate(tx, user.outletId, user.id);
        const last = await tx.billTemplateVersion.findFirst({
          where: { outletId: user.outletId },
          orderBy: { versionNumber: "desc" },
        });
        const template = await tx.billTemplate.findUniqueOrThrow({
          where: { outletId: user.outletId },
        });
        const version = await tx.billTemplateVersion.create({
          data: {
            outletId: user.outletId,
            templateId: template.id,
            versionNumber: (last?.versionNumber ?? 0) + 1,
            snapshot: source.snapshot ?? {},
            createdByUserId: user.id,
          },
        });
        await tx.billTemplate.update({
          where: { id: template.id },
          data: { currentVersionId: version.id },
        });
        await recordApproval(tx, user, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "bill_template_restore",
          reason: "Owner restored bill template",
          entityType: "bill_template",
          entityId: template.id,
          oldValues: { versionId: template.currentVersionId },
          newValues: {
            restoredFrom: source.id,
            versionId: version.id,
          },
        });
        return version;
      });
      return { versionId: saved.id, versionNumber: saved.versionNumber };
    },
  );

  app.post(
    "/owner/bill-series",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = requireOwner(request.authUser, reply);
      if (!user) {
        return;
      }
      const body = seriesSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid bill series" });
      }
      const approved = await approveOwner(
        deps,
        user,
        body.data,
        "bill_series_save",
        reply,
      );
      if (!approved) {
        return;
      }
      const financialYear = financialYearLabel();
      if (await seriesLocked(deps.prisma, user.outletId, financialYear)) {
        return reply.code(409).send({
          error: "Bill series is locked until the next financial year",
        });
      }
      const zonePrefixes = parseZonePrefixes(body.data.zonePrefixes ?? {});
      if (body.data.mode === "per_zone") {
        const prefixes = ZONE_CODES.map((zone) => zonePrefixes[zone] ?? "");
        if (prefixes.some((prefix) => !prefix)) {
          return reply.code(400).send({ error: "Each zone needs a prefix" });
        }
        if (new Set(prefixes).size !== prefixes.length) {
          return reply.code(400).send({ error: "Zone prefixes must be unique" });
        }
      }
      const outlet = await deps.prisma.$transaction(async (tx) => {
        const existing = await tx.outlet.findUniqueOrThrow({
          where: { id: user.outletId },
        });
        const updated = await tx.outlet.update({
          where: { id: user.outletId },
          data: {
            billSeriesMode: body.data.mode,
            billPrefix: body.data.prefix,
            billStartNumber: body.data.startNumber,
            zoneBillPrefixes: zonePrefixes,
          },
        });
        await tx.billSequence.deleteMany({
          where: { outletId: user.outletId, financialYear },
        });
        await recordApproval(tx, user, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "bill_series_save",
          reason: "Owner changed bill series",
          entityType: "outlet",
          entityId: user.outletId,
          oldValues: {
            mode: existing.billSeriesMode,
            prefix: existing.billPrefix,
            startNumber: existing.billStartNumber,
            zonePrefixes: existing.zoneBillPrefixes,
          },
          newValues: {
            mode: updated.billSeriesMode,
            prefix: updated.billPrefix,
            startNumber: updated.billStartNumber,
            zonePrefixes: updated.zoneBillPrefixes,
          },
        });
        return updated;
      });
      return {
        series: await seriesStatus(deps.prisma, outlet.id),
      };
    },
  );
}
