import type { OrderStatus } from "@pos/db";

const ALLOWED_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  open: ["kot_sent", "cancelled", "billed"],
  kot_sent: ["served", "billed", "void"],
  served: ["billed", "void"],
  billed: ["paid", "void"],
  paid: [],
  void: [],
  cancelled: [],
};

export class OrderRuleError extends Error {
  readonly statusCode: number;

  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

/** Return true when the order status may change from `from` to `to`. */
export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}

/** Throw when a status change is not allowed. */
export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) {
    throw new OrderRuleError(
      409,
      `Cannot change status from ${from} to ${to}`,
    );
  }
}

/** Item edits stay allowed after billing until the bill is paid. */
export function isEditableStatus(status: OrderStatus): boolean {
  return (
    status === "open" ||
    status === "kot_sent" ||
    status === "served" ||
    status === "billed"
  );
}

export function assertEditable(status: OrderStatus): void {
  if (!isEditableStatus(status)) {
    throw new OrderRuleError(409, "Order cannot be edited");
  }
}

/** Outdoor stall may bill from open. Other zones need kot_sent or served. */
export function canGenerateBill(
  status: OrderStatus,
  zoneCode: string,
): boolean {
  if (zoneCode === "outdoor_stall" || zoneCode === "banquet") {
    return status === "open" || status === "kot_sent" || status === "served";
  }
  return status === "kot_sent" || status === "served";
}
