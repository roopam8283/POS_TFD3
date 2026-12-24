import type { Prisma, PrismaClient, UserRole } from "@pos/db";
import type { AppConfig } from "../config.js";
import type { AuthUser } from "../types.js";
import { recordPinFailure } from "../auth/lockout.js";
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
  approvedAt: Date;
};

function isApproverRole(role: UserRole): boolean {
  return role === "owner" || role === "manager";
}

/** Verify a manager or owner PIN and apply login lockout. Does not write the success audit. */
export async function verifyApproval(
  prisma: PrismaClient,
  config: AppConfig,
  requester: AuthUser,
  input: Pick<ApprovalInput, "approverUserId" | "managerPin" | "action">,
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
    const failure = await recordPinFailure(
      prisma,
      approver.id,
      config.pinLockoutAttempts,
      config.pinLockoutMinutes,
      now,
    );
    await prisma.auditLog.create({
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
    });

    if (failure.locked) {
      throw new ApprovalError(423, "Account locked");
    }
    throw new ApprovalError(403, "Manager PIN required");
  }

  await prisma.user.update({
    where: { id: approver.id },
    data: { failedPinAttempts: 0, lockedUntil: null },
  });

  return {
    id: approver.id,
    role: approver.role,
    selfApproval: approver.id === requester.id,
    approvedAt: now,
  };
}

/** Write the approval audit row on the mutation transaction. */
export async function recordApproval(
  tx: Tx,
  requester: AuthUser,
  approved: ApprovedManager,
  input: ApprovalInput,
): Promise<void> {
  await tx.auditLog.create({
    data: {
      outletId: requester.outletId,
      actorUserId: approved.id,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      detail: {
        ...input.extraDetail,
        requestedByUserId: requester.id,
        approvedByUserId: approved.id,
        reason: input.reason,
        approvedAt: approved.approvedAt.toISOString(),
        oldValues: input.oldValues,
        newValues: input.newValues,
        selfApproval: approved.selfApproval,
      },
    },
  });
}

/** Verify a manager PIN, then write the success audit on the given transaction. */
export async function approveAction(
  prisma: PrismaClient,
  config: AppConfig,
  requester: AuthUser,
  input: ApprovalInput,
  tx?: Tx,
): Promise<ApprovedManager> {
  const approved = await verifyApproval(prisma, config, requester, input);
  if (tx) {
    await recordApproval(tx, requester, approved, input);
  } else {
    await prisma.$transaction(async (inner) => {
      await recordApproval(inner, requester, approved, input);
    });
  }
  return approved;
}
