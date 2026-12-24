import type { Prisma } from "@pos/db";
import { financialYearLabel } from "./financial-year.js";

type Tx = Prisma.TransactionClient;

export type ZonePrefixes = Record<string, string>;

export function parseZonePrefixes(value: unknown): ZonePrefixes {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  const result: ZonePrefixes = {};
  for (const [key, prefix] of Object.entries(value as Record<string, unknown>)) {
    if (typeof prefix === "string") {
      result[key] = prefix.trim();
    }
  }
  return result;
}

export function formatBillNumber(
  financialYear: string,
  number: number,
  prefix: string,
): string {
  return prefix ? `${prefix}-${financialYear}-${number}` : `${financialYear}-${number}`;
}

export async function seriesLocked(
  db: Tx | { bill: Tx["bill"] },
  outletId: string,
  financialYear = financialYearLabel(),
): Promise<boolean> {
  const count = await db.bill.count({
    where: { outletId, financialYear },
  });
  return count > 0;
}

export async function nextBillNumber(
  tx: Tx,
  outletId: string,
  financialYear: string,
  zoneCode: string,
): Promise<string> {
  const outlet = await tx.outlet.findUniqueOrThrow({
    where: { id: outletId },
  });
  const prefixes = parseZonePrefixes(outlet.zoneBillPrefixes);
  const perZone = outlet.billSeriesMode === "per_zone";
  const seriesKey = perZone ? zoneCode : "shared";
  const prefix = perZone ? (prefixes[zoneCode] ?? "") : outlet.billPrefix;

  await tx.billSequence.upsert({
    where: {
      outletId_financialYear_seriesKey: {
        outletId,
        financialYear,
        seriesKey,
      },
    },
    create: {
      outletId,
      financialYear,
      seriesKey,
      lastNumber: 0,
    },
    update: {},
  });

  const rows = await tx.$queryRaw<Array<{ last_number: number }>>`
    SELECT last_number
    FROM bill_sequences
    WHERE outlet_id = ${outletId}::uuid
      AND financial_year = ${financialYear}
      AND series_key = ${seriesKey}
    FOR UPDATE
  `;
  const lastNumber = rows[0]?.last_number ?? 0;
  const nextNumber =
    lastNumber === 0 ? Math.max(1, outlet.billStartNumber) : lastNumber + 1;
  await tx.billSequence.update({
    where: {
      outletId_financialYear_seriesKey: {
        outletId,
        financialYear,
        seriesKey,
      },
    },
    data: { lastNumber: nextNumber },
  });
  return formatBillNumber(financialYear, nextNumber, prefix);
}

export async function seriesStatus(
  db: Tx | { outlet: Tx["outlet"]; billSequence: Tx["billSequence"]; bill: Tx["bill"] },
  outletId: string,
): Promise<{
  financialYear: string;
  locked: boolean;
  mode: string;
  prefix: string;
  startNumber: number;
  zonePrefixes: ZonePrefixes;
  nextNumbers: Record<string, string>;
}> {
  const outlet = await db.outlet.findUniqueOrThrow({ where: { id: outletId } });
  const financialYear = financialYearLabel();
  const locked = await seriesLocked(db, outletId, financialYear);
  const prefixes = parseZonePrefixes(outlet.zoneBillPrefixes);
  const sequences = await db.billSequence.findMany({
    where: { outletId, financialYear },
  });
  const lastByKey = new Map(sequences.map((row) => [row.seriesKey, row.lastNumber]));
  const nextNumbers: Record<string, string> = {};
  if (outlet.billSeriesMode === "per_zone") {
    for (const zone of ["ground_dining", "outdoor_stall", "banquet", "rooms"]) {
      const last = lastByKey.get(zone) ?? 0;
      const next = last === 0 ? Math.max(1, outlet.billStartNumber) : last + 1;
      nextNumbers[zone] = formatBillNumber(
        financialYear,
        next,
        prefixes[zone] ?? "",
      );
    }
  } else {
    const last = lastByKey.get("shared") ?? 0;
    const next = last === 0 ? Math.max(1, outlet.billStartNumber) : last + 1;
    nextNumbers.shared = formatBillNumber(financialYear, next, outlet.billPrefix);
  }
  return {
    financialYear,
    locked,
    mode: outlet.billSeriesMode,
    prefix: outlet.billPrefix,
    startNumber: outlet.billStartNumber,
    zonePrefixes: prefixes,
    nextNumbers,
  };
}
