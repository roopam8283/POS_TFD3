import { describe, expect, it } from "vitest";
import { renderBill } from "../src/render/bill";
import { renderKot } from "../src/render/kot";
import { renderEventSheet } from "../src/render/event-sheet";
import { renderBookingReceipt } from "../src/render/booking-receipt";
import { encodeEscPos } from "../src/escpos";

describe("print rendering", () => {
  it("renders a KOT with station items and notes", () => {
    const text = renderKot({
      orderNumber: "12",
      tableOrToken: "Table T1",
      time: "2026-12-21 10:00:00",
      staffName: "Waiter",
      station: "main_kitchen",
      items: [{ quantity: 2, name: "Dal Tadka", note: "less spicy" }],
    });
    expect(text).toContain("KOT");
    expect(text).toContain("Order 12");
    expect(text).toContain("Table T1");
    expect(text).toContain("2 x Dal Tadka");
    expect(text).toContain("less spicy");
    expect(text).not.toContain("DUPLICATE");
  });

  it("renders a bill with tax, payments, and thank you", () => {
    const text = renderBill({
      outletName: "Top Family Dhaba",
      outletAddress: "Haryana, India",
      billNumber: "2026-27-1",
      time: "2026-12-21 10:00:00",
      items: [{ quantity: 1, name: "Golgappa", unitPricePaise: 4000 }],
      taxBreakup: [
        {
          partAName: "CGST",
          partAPaise: 100,
          partBName: "SGST",
          partBPaise: 100,
        },
      ],
      discountPaise: 0,
      roundingPaise: 0,
      totalPaise: 4200,
      payments: [{ method: "cash", amountPaise: 4200 }],
    });
    expect(text).toContain("Top Family Dhaba");
    expect(text).toContain("Bill 2026-27-1");
    expect(text).toContain("CGST");
    expect(text).toContain("Rs.42.00");
    expect(text).toContain("CASH");
    expect(text).toContain("Thank you");
  });

  it("marks duplicate slips and adds cut plus optional drawer pulse", () => {
    const text = renderKot({
      orderNumber: "12",
      tableOrToken: "Table T1",
      time: "now",
      staffName: "Waiter",
      station: "main_kitchen",
      items: [{ quantity: 1, name: "Dal Tadka", note: null }],
      isDuplicate: true,
    });
    expect(text).toContain("DUPLICATE");

    const withoutDrawer = encodeEscPos("hello");
    const withDrawer = encodeEscPos("hello", { openDrawer: true });
    expect(withoutDrawer.includes(Buffer.from([0x1b, 0x70]))).toBe(false);
    expect(withDrawer.includes(Buffer.from([0x1b, 0x70]))).toBe(true);
    expect(withoutDrawer.includes(Buffer.from([0x1d, 0x56]))).toBe(true);
  });

  it("renders an event sheet and a booking receipt", () => {
    const sheet = renderEventSheet({
      outletName: "Top Family Dhaba",
      customerName: "Asha",
      eventType: "Wedding",
      hallName: "Hall",
      startsAt: "2027-02-10 10:00",
      endsAt: "2027-02-10 16:00",
      guestCount: 100,
      menuLines: ["100 x Banquet package"],
      notes: ["Manager: Need stage"],
      specialRequests: "Jain food",
    });
    expect(sheet).toContain("EVENT SHEET");
    expect(sheet).toContain("100 x Banquet package");
    expect(sheet).toContain("Jain food");

    const receipt = renderBookingReceipt({
      outletName: "Top Family Dhaba",
      outletAddress: "Haryana, India",
      customerName: "Asha",
      customerPhone: "9999999999",
      eventType: "Wedding",
      hallName: "Hall",
      startsAt: "2027-02-10 10:00",
      guestCount: 100,
      packagePerPlatePaise: 80000,
      advancePaise: 100000,
      balancePaise: 7900000,
      payments: [{ method: "upi", amountPaise: 100000, paidAt: "2026-12-24 10:00" }],
    });
    expect(receipt).toContain("BOOKING RECEIPT");
    expect(receipt).toContain("Advance");
  });
});
