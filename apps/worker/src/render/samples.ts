import {
  defaultTemplateSnapshot,
  type BillTemplateSnapshot,
} from "./bill-layout.js";
import type { BillRenderInput } from "./bill.js";

export const SAMPLE_TEMPLATE: BillTemplateSnapshot = defaultTemplateSnapshot({
  businessName: "Top Family Dhaba",
  address: "Haryana, India",
  phones: "9999999999",
  gstin: "",
  fssai: "",
});

function baseSample(
  zoneCode: string,
  extras: Partial<BillRenderInput>,
): BillRenderInput {
  return {
    template: SAMPLE_TEMPLATE,
    zoneCode,
    billNumber: "2026-27-12",
    dateLabel: "10-Dec-2026",
    items: [],
    taxBreakup: [],
    subtotalPaise: 0,
    discountPaise: 0,
    roundingPaise: 0,
    totalPaise: 0,
    payments: [],
    ...extras,
  };
}

export function sampleBillInput(zoneCode: string): BillRenderInput {
  if (zoneCode === "outdoor_stall") {
    return baseSample(zoneCode, {
      billNumber: "2026-27-21",
      header: { tokenNo: "42", cashier: "Cashier" },
      items: [
        { quantity: 2, name: "Masala Chai", unitPricePaise: 2000 },
        { quantity: 1, name: "Samosa", unitPricePaise: 3000 },
      ],
      taxBreakup: [
        {
          taxRateBps: 500,
          partAName: "CGST",
          partAPaise: 175,
          partBName: "SGST",
          partBPaise: 175,
        },
      ],
      subtotalPaise: 7000,
      totalPaise: 7400,
      payments: [{ method: "cash", amountPaise: 7400, changePaise: 100 }],
      changeDuePaise: 100,
    });
  }
  if (zoneCode === "banquet") {
    return baseSample(zoneCode, {
      billNumber: "2026-27-31",
      header: {
        eventName: "Wedding",
        bookingRef: "2026-27-31",
        hall: "Hall",
        eventDate: "10-Feb-2027",
        guestCount: 100,
        customerName: "Asha",
      },
      items: [
        {
          quantity: 100,
          name: "Banquet package",
          unitPricePaise: 45000,
          kind: "package",
        },
        { quantity: 10, name: "Extra sweet", unitPricePaise: 5000, kind: "extra" },
      ],
      taxBreakup: [
        {
          taxRateBps: 500,
          partAName: "CGST",
          partAPaise: 11375,
          partBName: "SGST",
          partBPaise: 11375,
        },
      ],
      subtotalPaise: 4550000,
      totalPaise: 4772800,
      advancePaidPaise: 1000000,
      balanceDuePaise: 3772800,
      payments: [],
    });
  }
  if (zoneCode === "rooms") {
    return mixedTaxRoomSample();
  }
  return baseSample("ground_dining", {
    header: { tableNo: "T1", guestName: "Riya", waiter: "Waiter" },
    items: [
      {
        quantity: 2,
        name: "Dal Tadka with extra butter and coriander",
        unitPricePaise: 18000,
      },
      { quantity: 4, name: "Tandoori Roti", unitPricePaise: 2500 },
    ],
    taxBreakup: [
      {
        taxRateBps: 500,
        partAName: "CGST",
        partAPaise: 1150,
        partBName: "SGST",
        partBPaise: 1150,
      },
    ],
    subtotalPaise: 46000,
    totalPaise: 48300,
    payments: [{ method: "upi", amountPaise: 48300 }],
  });
}

export function mixedTaxRoomSample(): BillRenderInput {
  return baseSample("rooms", {
    billNumber: "2026-27-41",
    header: {
      roomNo: "201",
      guestName: "Meera",
      checkIn: "08-Dec-2026",
      checkOut: "10-Dec-2026",
      nights: 2,
      guestGstin: "06AAAAA0000A1Z5",
    },
    items: [
      {
        quantity: 1,
        name: "Room night 08-Dec-2026",
        unitPricePaise: 250000,
        kind: "room_night",
      },
      {
        quantity: 1,
        name: "Room night 09-Dec-2026",
        unitPricePaise: 250000,
        kind: "room_night",
      },
      {
        quantity: 2,
        name: "Dal Tadka",
        unitPricePaise: 18000,
        kind: "room_service",
      },
      {
        quantity: 1,
        name: "Laundry",
        unitPricePaise: 20000,
        kind: "extra",
      },
    ],
    taxBreakup: [
      {
        taxRateBps: 500,
        partAName: "CGST",
        partAPaise: 900,
        partBName: "SGST",
        partBPaise: 900,
      },
      {
        taxRateBps: 1200,
        partAName: "CGST",
        partAPaise: 30000,
        partBName: "SGST",
        partBPaise: 30000,
      },
      {
        taxRateBps: 1800,
        partAName: "CGST",
        partAPaise: 1800,
        partBName: "SGST",
        partBPaise: 1800,
      },
    ],
    subtotalPaise: 556000,
    discountPaise: 10000,
    roundingPaise: 0,
    totalPaise: 611400,
    advancePaidPaise: 200000,
    balancePaidPaise: 411400,
    payments: [{ method: "cash", amountPaise: 411400 }],
  });
}
