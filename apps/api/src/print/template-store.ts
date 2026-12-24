import type { Prisma, PrismaClient } from "@pos/db";
import {
  defaultTemplateSnapshot,
  parseTemplateSnapshot,
  type BillTemplateSnapshot,
} from "@pos/worker";

type Db = PrismaClient | Prisma.TransactionClient;

export async function ensureDefaultTemplate(
  db: Db,
  outletId: string,
  createdByUserId?: string,
): Promise<{ id: string; snapshot: BillTemplateSnapshot }> {
  const existing = await db.billTemplate.findUnique({
    where: { outletId },
    include: { currentVersion: true },
  });
  if (existing) {
    return {
      id: existing.currentVersion.id,
      snapshot: parseTemplateSnapshot(existing.currentVersion.snapshot),
    };
  }
  const outlet = await db.outlet.findUniqueOrThrow({ where: { id: outletId } });
  const snapshot = defaultTemplateSnapshot({
    businessName: outlet.name,
    address: outlet.address,
    phones: outlet.phone,
    gstin: outlet.gstin,
    fssai: outlet.fssai,
    paperWidthChars: outlet.paperWidthChars === 48 ? 48 : 42,
  });
  const version = await db.billTemplateVersion.create({
    data: {
      outletId,
      versionNumber: 1,
      snapshot,
      createdByUserId,
    },
  });
  const template = await db.billTemplate.create({
    data: {
      outletId,
      currentVersionId: version.id,
    },
  });
  await db.billTemplateVersion.update({
    where: { id: version.id },
    data: { templateId: template.id },
  });
  return { id: version.id, snapshot };
}

export async function loadTemplateVersion(
  db: Db,
  outletId: string,
  versionId: string | null,
): Promise<{ id: string; snapshot: BillTemplateSnapshot }> {
  if (versionId) {
    const version = await db.billTemplateVersion.findFirst({
      where: { id: versionId, outletId },
    });
    if (version) {
      return {
        id: version.id,
        snapshot: parseTemplateSnapshot(version.snapshot),
      };
    }
  }
  return ensureDefaultTemplate(db, outletId);
}
