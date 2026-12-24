/** True when two hall bookings overlap after applying the buffer on both sides. */
export function bookingsOverlap(
  leftStart: Date,
  leftEnd: Date,
  rightStart: Date,
  rightEnd: Date,
  bufferMinutes: number,
): boolean {
  const bufferMs = bufferMinutes * 60 * 1000;
  const leftFrom = leftStart.getTime() - bufferMs;
  const leftTo = leftEnd.getTime() + bufferMs;
  const rightFrom = rightStart.getTime() - bufferMs;
  const rightTo = rightEnd.getTime() + bufferMs;
  return leftFrom < rightTo && rightFrom < leftTo;
}

export function netAdvancePaise(
  payments: Array<{ amountPaise: number }>,
  refunds: Array<{ amountPaise: number }>,
): number {
  const paid = payments.reduce((sum, row) => sum + row.amountPaise, 0);
  const refunded = refunds.reduce((sum, row) => sum + row.amountPaise, 0);
  return Math.max(0, paid - refunded);
}
