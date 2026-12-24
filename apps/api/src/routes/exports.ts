import { createReadStream, existsSync, realpathSync } from "node:fs";
import path from "node:path";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppDeps } from "../types.js";
import { requireManager } from "../plugins/auth.js";
import {
  ApprovalError,
  recordApproval,
  verifyApproval,
} from "../approvals/approve.js";
import { throwIfFault } from "../billing/transaction-fault.js";
import { approvalFields } from "../approvals/body.js";
import { exportDirectory } from "../backup/config.js";
import { monthRange } from "../export/dates.js";
import {
  DATA_TYPES,
  buildManifest,
  collectExport,
  renderExportFiles,
  zipExport,
  type DataType,
} from "../export/build.js";

const createSchema = z.object({
  month: z.string().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  types: z.array(z.enum(DATA_TYPES)).min(1),
  format: z.enum(["csv", "json"]),
  ...approvalFields,
});

const idParamsSchema = z.object({ id: z.string().uuid() });

export async function registerExportRoutes(
  app: FastifyInstance,
  deps: AppDeps,
): Promise<void> {
  app.get(
    "/exports",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const rows = await deps.prisma.exportRecord.findMany({
        where: { outletId: user.outletId },
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      return {
        exports: rows.map((row) => ({
          id: row.id,
          format: row.format,
          rangeFrom: row.rangeFrom,
          rangeTo: row.rangeTo,
          dataTypes: row.dataTypes,
          fileName: row.fileName,
          createdAt: row.createdAt.toISOString(),
        })),
      };
    },
  );

  app.post(
    "/exports",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const body = createSchema.safeParse(request.body);
      if (!body.success) {
        return reply.code(400).send({ error: "Invalid export" });
      }

      let range: { from: string; to: string };
      try {
        range = body.data.month
          ? monthRange(body.data.month)
          : { from: body.data.from ?? "", to: body.data.to ?? "" };
        if (!range.from || !range.to) {
          return reply.code(400).send({ error: "Choose a month or a date range" });
        }
      } catch (error) {
        return reply
          .code(400)
          .send({ error: error instanceof Error ? error.message : "Invalid range" });
      }

      const types = body.data.types as DataType[];
      let approved;
      try {
        approved = await verifyApproval(deps.prisma, deps.config, user, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "export_create",
        });
      } catch (error) {
        if (error instanceof ApprovalError) {
          return reply.code(error.statusCode).send({ error: error.message });
        }
        throw error;
      }

      const outlet = await deps.prisma.outlet.findUniqueOrThrow({
        where: { id: user.outletId },
      });
      const collected = await collectExport(
        deps.prisma,
        user.outletId,
        range.from,
        range.to,
        types,
      );
      const files = renderExportFiles(collected, types, body.data.format);
      const manifest = buildManifest({
        outlet: { id: outlet.id, code: outlet.code, name: outlet.name },
        from: range.from,
        to: range.to,
        files,
      });
      const fileName = `export-${outlet.code}-${range.from}-${range.to}.${body.data.format}.zip`;
      const filePath = zipExport(
        exportDirectory(),
        fileName,
        files,
        manifest,
      );
      const saved = await deps.prisma.$transaction(async (tx) => {
        const row = await tx.exportRecord.create({
          data: {
            outletId: user.outletId,
            createdByUserId: user.id,
            format: body.data.format,
            rangeFrom: range.from,
            rangeTo: range.to,
            dataTypes: types,
            fileName,
            filePath,
          },
        });
        await recordApproval(tx, user, approved, {
          approverUserId: body.data.approverUserId,
          managerPin: body.data.managerPin,
          action: "export_create",
          reason: "Create export",
          entityType: "export",
          entityId: row.id,
          oldValues: {},
          newValues: {
            format: body.data.format,
            rangeFrom: range.from,
            rangeTo: range.to,
            types,
          },
          extraDetail: {
            format: body.data.format,
            rangeFrom: range.from,
            rangeTo: range.to,
            range,
            types,
          },
        });
        throwIfFault("export");
        return row;
      });

      return reply.code(201).send({
        export: { id: saved.id, fileName: saved.fileName },
      });
    },
  );

  app.get(
    "/exports/:id/download",
    { preHandler: [app.authenticate] },
    async (request, reply) => {
      const user = request.authUser;
      if (!requireManager(user) || !user) {
        return reply.code(403).send({ error: "Forbidden" });
      }
      const params = idParamsSchema.safeParse(request.params);
      if (!params.success) {
        return reply.code(400).send({ error: "Invalid export id" });
      }
      const row = await deps.prisma.exportRecord.findFirst({
        where: { id: params.data.id, outletId: user.outletId },
      });
      if (!row) {
        return reply.code(404).send({ error: "Export not found" });
      }

      let exportRoot: string;
      let resolvedPath: string;
      try {
        exportRoot = realpathSync(exportDirectory());
        resolvedPath = realpathSync(row.filePath);
      } catch {
        return reply.code(404).send({ error: "Export not found" });
      }
      const rootPrefix = exportRoot.endsWith(path.sep)
        ? exportRoot
        : `${exportRoot}${path.sep}`;
      if (resolvedPath !== exportRoot && !resolvedPath.startsWith(rootPrefix)) {
        return reply.code(404).send({ error: "Export not found" });
      }
      if (!existsSync(resolvedPath)) {
        return reply.code(404).send({ error: "Export not found" });
      }

      reply.header("Content-Type", "application/zip");
      reply.header(
        "Content-Disposition",
        `attachment; filename="${row.fileName}"`,
      );
      return reply.send(createReadStream(resolvedPath));
    },
  );
}
