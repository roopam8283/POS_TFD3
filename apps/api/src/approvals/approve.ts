import type { Prisma, PrismaClient, UserRole } from "@pos/db";
import type { AppConfig } from "../config.js";
import type { AuthUser } from "../types.js";
import { isValidPin, verifyPin } from "../auth/pin.js";

type Tx = Prisma.TransactionClient;

export class ApprovalError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export type ApprovalInput = {
  approverUserId: string;
  managerPin: string;
  action: string;
  reason: string;
  entityType: string;
  entityId?: string;
  oldValues: Prisma.InputJsonValue;
  newValues: Prisma.InputJsonValue;
  extraDetail?: Prisma.InputJsonObject;
};

export type ApprovedManager = {
  id: string;
  role: UserRole;
  selfApproval: boolean;
};

function isApproverRole(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

/** Verify a manager or owner PIN, apply login lockout, and write the audit row. */
export async function approveAction(
  prisma: PrismaClient,
  config: AppConfig,
  requester: AuthUser,
  input: ApprovalInput,
  tx?: Tx,
): Promise<ApprovedManager> {
  if (!isValidPin(input.managerPin)) {
    throw new ApprovalError(400, "PIN must be at least 4 digits");
  }

  const now = new Date();
  const approver = await prisma.user.findFirst({
    where: { id: input.approverUserId, outletId: requester.outletId },
  });

  if (!approver || !approver.isActive || !isApproverRole(approver.role)) {
    throw new ApprovalError(403, "Manager approval required");
  }

  if (approver.lockedUntil && approver.lockedUntil.getTime() > now.getTime()) {
    await prisma.auditLog.create({
      data: {
        outletId: requester.outletId,
        actorUserId: approver.id,
        action: "approval_failed",
        entityType: "user",
        entityId: approver.id,
        detail: { reason: "locked", requestedByUserId: requester.id },
      },
    });
    throw new ApprovalError(423, "Account locked");
  }

  const pinOk = await verifyPin(input.managerPin, approver.pinHash);
  if (!pinOk) {
    const lockExpired =
      approver.lockedUntil !== null &&
      approver.lockedUntil.getTime() <= now.getTime();
    const previousAttempts = lockExpired ? 0 : approver.failedPinAttempts;
    const failedPinAttempts = previousAttempts + 1;
    const shouldLock = failedPinAttempts >= config.pinLockoutAttempts;
    const lockedUntil = shouldLock
      ? new Date(now.getTime() + config.pinLockoutMinutes * 60 * 1000)
      : null;

    await prisma.$transaction([
      prisma.user.update({
        where: { id: approver.id },
        data: { failedPinAttempts, lockedUntil },
      }),
      prisma.auditLog.create({
        data: {
          outletId: requester.outletId,
          actorUserId: approver.id,
          action: "approval_failed",
          entityType: "user",
          entityId: approver.id,
          detail: {
            reason: "invalid_pin",
            requestedByUserId: requester.id,
            action: input.action,
          },
        },
      }),
    ]);

    if (shouldLock) {
      throw new ApprovalError(423, "Account locked");
    }
    throw new ApprovalError(403, "Manager PIN required");
  }

  await prisma.user.update({
    where: { id: approver.id },
    data: { failedPinAttempts: 0, lockedUntil: null },
  });

  const selfApproval = approver.id === requester.id;
  const db = tx ?? prisma;
  await db.auditLog.create({
    data: {
      outletId: requester.outletId,
      actorUserId: approver.id,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      detail: {
        ...input.extraDetail,
        requestedByUserId: requester.id,
        approvedByUserId: approver.id,
        reason: input.reason,
        approvedAt: now.toISOString(),
        oldValues: input.oldValues,
        newValues: input.newValues,
        selfApproval,
      },
    },
  });

  return { id: approver.id, role: approver.role, selfApproval };
}
