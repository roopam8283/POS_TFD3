import { describe, expect, it } from "vitest";
import { renderBill } from "../src/render/bill";
import { renderKot } from "../src/render/kot";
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
});
