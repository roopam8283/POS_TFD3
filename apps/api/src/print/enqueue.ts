import type { Prisma } from "@pos/db";
import {
  renderBillSlip,
  renderBookingReceipt,
  renderEventSheet,
  renderKot,
  renderToken,
  type BillRenderInput,
  type BillRenderItem,
} from "@pos/worker";
import { billDateFromIsoDate, billDateLabel } from "./bill-date.js";
import { loadTemplateVersion } from "./template-store.js";

type Tx = Prisma.TransactionClient;

type TaxBreakupLine = {
  taxRateBps?: number;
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

async function hsnForItem(
  tx: Tx,
  menuItemId: string,
  stayRoomTypeHsn: string | undefined,
  kind: BillRenderItem["kind"],
): Promise<string> {
  if (kind === "room_night" && stayRoomTypeHsn) {
    return stayRoomTypeHsn;
  }
  const item = await tx.menuItem.findUnique({
    where: { id: menuItemId },
    include: { category: true },
  });
  return item?.category.hsnSac ?? "";
}

export async function buildBillRenderInput(
  tx: Tx,
  input: {
    outletId: string;
    billId: string;
    isDuplicate?: boolean;
    templateSnapshot?: BillRenderInput["template"];
  },
): Promise<{
  renderInput: BillRenderInput;
  zoneCode: string;
  templateVersionId: string;
}> {
  const bill = await tx.bill.findFirstOrThrow({
    where: { id: input.billId, outletId: input.outletId },
    include: {
      payments: true,
      order: {
        include: {
          items: { orderBy: { createdAt: "asc" } },
          zone: true,
          table: true,
          openedByUser: true,
          booking: { include: { table: true } },
        },
      },
      stay: {
        include: {
          room: { include: { roomType: true } },
          lines: { where: { removed: false } },
        },
      },
    },
  });
  const zoneCode = bill.zoneCode || bill.order.zone.code;
  const template = input.templateSnapshot
    ? { id: bill.templateVersionId ?? "", snapshot: input.templateSnapshot }
    : await loadTemplateVersion(tx, input.outletId, bill.templateVersionId);

  const stay = bill.stay;
  const booking = bill.order.booking;
  const roomHsn = stay?.room.roomType.hsnSac;
  const items: BillRenderItem[] = [];

  if (stay) {
    for (const line of stay.lines.filter((row) => row.kind !== "discount")) {
      const kind =
        line.kind === "room_night" ||
        line.kind === "room_service" ||
        line.kind === "extra"
          ? line.kind
          : "item";
      items.push({
        quantity: line.quantity,
        name: line.description,
        unitPricePaise: line.unitPricePaise,
        kind,
        hsnSac: await hsnForItem(
          tx,
          line.menuItemId ?? bill.order.items[0]?.menuItemId ?? "",
          roomHsn,
          kind,
        ),
      });
    }
  } else {
    for (const item of bill.order.items) {
      items.push({
        quantity: item.quantity,
        name: item.itemName,
        unitPricePaise: item.unitPricePaise,
        kind: booking && item.itemName === "Banquet package" ? "package" : "item",
        hsnSac: await hsnForItem(tx, item.menuItemId, undefined, "item"),
      });
    }
  }

  const paidPaise = bill.payments.reduce(
    (sum, payment) => sum + payment.amountPaise,
    0,
  );
  const changeDuePaise = bill.payments.reduce(
    (sum, payment) => sum + (payment.changePaise ?? 0),
    0,
  );
  const remaining = Math.max(
    0,
    bill.totalPaise - bill.advanceDeductedPaise - paidPaise,
  );

  const header: BillRenderInput["header"] = {};
  if (zoneCode === "outdoor_stall") {
    header.tokenNo = bill.order.orderNumber;
    header.cashier = bill.order.openedByUser.name;
  } else if (zoneCode === "banquet" && booking) {
    header.eventName = booking.eventType;
    header.bookingRef = bill.billNumber;
    header.hall = booking.table.name;
    header.eventDate = billDateLabel(booking.startsAt);
    header.guestCount = booking.guestCount;
    header.customerName = booking.customerName;
  } else if (zoneCode === "rooms" && stay) {
    header.roomNo = stay.room.number;
    header.guestName = stay.guestName;
    header.checkIn = billDateLabel(stay.checkedInAt);
    header.checkOut = stay.checkedOutAt
      ? billDateLabel(stay.checkedOutAt)
      : billDateFromIsoDate(stay.expectedCheckOutDate);
    header.nights = stay.lines.filter(
      (line) => line.kind === "room_night" && !line.removed,
    ).length;
    if (stay.guestGstin) {
      header.guestGstin = stay.guestGstin;
    }
  } else {
    header.tableNo = bill.order.table?.name;
    header.guestName = bill.order.guestName ?? undefined;
    header.waiter = bill.order.openedByUser.name;
  }

  return {
    zoneCode,
    templateVersionId: template.id,
    renderInput: {
      template: template.snapshot,
      zoneCode,
      billNumber: bill.billNumber,
      dateLabel: billDateLabel(bill.createdAt),
      items,
      taxBreakup: bill.taxBreakup as TaxBreakupLine[],
      subtotalPaise: bill.subtotalPaise,
      discountPaise: bill.discountPaise,
      roundingPaise: bill.roundingPaise,
      totalPaise: bill.totalPaise,
      payments: bill.payments.map((payment) => ({
        method: payment.method,
        amountPaise: payment.amountPaise,
        changePaise: payment.changePaise,
      })),
      changeDuePaise,
      advancePaidPaise: bill.advanceDeductedPaise || undefined,
      balanceDuePaise:
        bill.advanceDeductedPaise > 0 && remaining > 0 ? remaining : undefined,
      balancePaidPaise:
        bill.advanceDeductedPaise > 0 && paidPaise > 0 ? paidPaise : undefined,
      header,
      isDuplicate: input.isDuplicate,
    },
  };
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
  });
  const built = await buildBillRenderInput(tx, {
    ...input,
    // Reprints and later prints keep the version stored on first print.
  });
  if (!bill.templateVersionId || !bill.zoneCode) {
    await tx.bill.update({
      where: { id: input.billId },
      data: {
        zoneCode: built.zoneCode,
        templateVersionId: bill.templateVersionId ?? built.templateVersionId,
      },
    });
  }
  const slip = renderBillSlip(built.renderInput);
  const printer = await printerForStation(tx, input.outletId, "counter");
  const job = await tx.printJob.create({
    data: {
      outletId: input.outletId,
      printerId: printer?.id,
      jobType: input.isDuplicate ? "reprint" : "bill",
      payload: { billId: input.billId, billNumber: built.renderInput.billNumber },
      renderedText: slip.text,
      renderDocument: slip.document,
      printerTarget: printer?.ipAddress,
      isDuplicate: Boolean(input.isDuplicate),
      openDrawer: input.openDrawer,
      templateVersionId: built.templateVersionId,
      zoneCode: built.zoneCode,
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
