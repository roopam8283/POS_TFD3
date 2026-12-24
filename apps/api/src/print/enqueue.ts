import type { Prisma } from "@pos/db";
import {
  renderBill,
  renderBookingReceipt,
  renderEventSheet,
  renderKot,
  renderToken,
} from "@pos/worker";

type Tx = Prisma.TransactionClient;

type TaxBreakupLine = {
  partAName: string;
  partAPaise: number;
  partBName: string;
  partBPaise: number;
};

function nowLabel(): string {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

async function printerForStation(
  tx: Tx,
  outletId: string,
  station: string,
) {
  return tx.printer.findFirst({
    where: { outletId, station, isActive: true },
  });
}

export async function enqueueKotJobs(
  tx: Tx,
  input: {
    outletId: string;
    orderId: string;
    orderNumber: string;
    tableOrToken: string;
    staffName: string;
    zoneCode: string;
    items: Array<{
      quantity: number;
      itemName: string;
      note: string | null;
      menuItemId: string;
    }>;
  },
): Promise<void> {
  const menuItems = await tx.menuItem.findMany({
    where: { id: { in: input.items.map((item) => item.menuItemId) } },
    select: { id: true, kitchenStation: true },
  });
  const stationByItem = new Map(
    menuItems.map((item) => [item.id, item.kitchenStation]),
  );

  const grouped = new Map<string, typeof input.items>();
  for (const item of input.items) {
    const station = stationByItem.get(item.menuItemId) ?? "main_kitchen";
    const list = grouped.get(station) ?? [];
    list.push(item);
    grouped.set(station, list);
  }

  const time = nowLabel();
  for (const [station, items] of grouped) {
    const printer = await printerForStation(tx, input.outletId, station);
    const renderedText = renderKot({
      orderNumber: input.orderNumber,
      tableOrToken: input.tableOrToken,
      time,
      staffName: input.staffName,
      station,
      items: items.map((item) => ({
        quantity: item.quantity,
        name: item.itemName,
        note: item.note,
      })),
    });
    await tx.printJob.create({
      data: {
        outletId: input.outletId,
        printerId: printer?.id,
        jobType: "kot",
        payload: {
          orderId: input.orderId,
          station,
          itemNames: items.map((item) => item.itemName),
        },
        renderedText,
        printerTarget: printer?.ipAddress,
        status: "queued",
      },
    });
  }

  if (input.zoneCode === "outdoor_stall") {
    const printer = await printerForStation(tx, input.outletId, "chaat");
    const renderedText = renderToken({
      orderNumber: input.orderNumber,
      time,
      items: input.items.map((item) => ({
        quantity: item.quantity,
        name: item.itemName,
      })),
    });
    await tx.printJob.create({
      data: {
        outletId: input.outletId,
        printerId: printer?.id,
        jobType: "token",
        payload: { orderId: input.orderId },
        renderedText,
        printerTarget: printer?.ipAddress,
        status: "queued",
      },
    });
  }
}

export async function enqueueBillJob(
  tx: Tx,
  input: {
    outletId: string;
    billId: string;
    openDrawer: boolean;
    isDuplicate?: boolean;
  },
): Promise<{ id: string; status: string }> {
  const bill = await tx.bill.findFirstOrThrow({
    where: { id: input.billId, outletId: input.outletId },
    include: {
      payments: true,
      order: { include: { items: true } },
    },
  });
  const outlet = await tx.outlet.findUniqueOrThrow({
    where: { id: input.outletId },
  });
  const printer = await printerForStation(tx, input.outletId, "counter");
  const taxBreakup = bill.taxBreakup as TaxBreakupLine[];
  const renderedText = renderBill({
    outletName: outlet.name,
    outletAddress: outlet.address,
    billNumber: bill.billNumber,
    time: nowLabel(),
    items: bill.order.items.map((item) => ({
      quantity: item.quantity,
      name: item.itemName,
      unitPricePaise: item.unitPricePaise,
    })),
    taxBreakup,
    discountPaise: bill.discountPaise,
    roundingPaise: bill.roundingPaise,
    totalPaise: bill.totalPaise,
    payments: bill.payments.map((payment) => ({
      method: payment.method,
      amountPaise: payment.amountPaise,
    })),
    isDuplicate: input.isDuplicate,
  });

  const job = await tx.printJob.create({
    data: {
      outletId: input.outletId,
      printerId: printer?.id,
      jobType: input.isDuplicate ? "reprint" : "bill",
      payload: { billId: bill.id, billNumber: bill.billNumber },
      renderedText,
      printerTarget: printer?.ipAddress,
      isDuplicate: Boolean(input.isDuplicate),
      openDrawer: input.openDrawer,
      status: "queued",
    },
  });
  return { id: job.id, status: job.status };
}

export async function enqueueEventSheetJob(
  tx: Tx,
  input: {
    outletId: string;
    bookingId: string;
    renderedText: string;
  },
): Promise<{ id: string; status: string }> {
  const printer =
    (await printerForStation(tx, input.outletId, "banquet_prep")) ??
    (await printerForStation(tx, input.outletId, "counter"));
  const job = await tx.printJob.create({
    data: {
      outletId: input.outletId,
      printerId: printer?.id,
      jobType: "event_sheet",
      payload: { bookingId: input.bookingId },
      renderedText: input.renderedText,
      printerTarget: printer?.ipAddress,
      status: "queued",
    },
  });
  return { id: job.id, status: job.status };
}

export async function enqueueBookingReceiptJob(
  tx: Tx,
  input: {
    outletId: string;
    bookingId: string;
    renderedText: string;
  },
): Promise<{ id: string; status: string }> {
  const printer = await printerForStation(tx, input.outletId, "counter");
  const job = await tx.printJob.create({
    data: {
      outletId: input.outletId,
      printerId: printer?.id,
      jobType: "booking_receipt",
      payload: { bookingId: input.bookingId },
      renderedText: input.renderedText,
      printerTarget: printer?.ipAddress,
      status: "queued",
    },
  });
  return { id: job.id, status: job.status };
}

export { renderBookingReceipt, renderEventSheet };
