import { describe, expect, it } from "vitest";
import { calculateBill } from "../src/billing/calculate";

const exclusive = {
  pricesIncludeTax: false,
  roundToWholeRupee: false,
  taxPartAName: "CGST",
  taxPartBName: "SGST",
};

const inclusive = {
  ...exclusive,
  pricesIncludeTax: true,
};

describe("calculateBill", () => {
  it("adds tax on exclusive prices", () => {
    const bill = calculateBill(
      [{ quantity: 1, unitPricePaise: 18000, taxRateBps: 500 }],
      exclusive,
    );
    expect(bill.subtotalPaise).toBe(18000);
    expect(bill.taxPaise).toBe(900);
    expect(bill.totalPaise).toBe(18900);
  });

  it("extracts tax from inclusive prices", () => {
    const bill = calculateBill(
      [{ quantity: 1, unitPricePaise: 18900, taxRateBps: 500 }],
      inclusive,
    );
    expect(bill.subtotalPaise + bill.taxPaise).toBe(18900);
    expect(bill.totalPaise).toBe(18900);
    expect(bill.taxPaise).toBeGreaterThan(0);
  });

  it("groups multiple tax rates and splits CGST/SGST from config names", () => {
    const bill = calculateBill(
      [
        { quantity: 1, unitPricePaise: 10000, taxRateBps: 500 },
        { quantity: 1, unitPricePaise: 10000, taxRateBps: 1200 },
      ],
      exclusive,
    );
    expect(bill.taxBreakup).toHaveLength(2);
    expect(bill.taxBreakup[0]?.partAName).toBe("CGST");
    expect(bill.taxBreakup[0]?.partBName).toBe("SGST");
    expect(
      (bill.taxBreakup[0]?.partAPaise ?? 0) + (bill.taxBreakup[0]?.partBPaise ?? 0),
    ).toBe(bill.taxBreakup[0]?.taxPaise);
  });

  it("rounds the payable total to a whole rupee", () => {
    const bill = calculateBill(
      [{ quantity: 1, unitPricePaise: 18000, taxRateBps: 500 }],
      { ...exclusive, roundToWholeRupee: true },
    );
    expect(bill.totalPaise % 100).toBe(0);
    expect(bill.roundingPaise).toBe(bill.totalPaise - 18900);
  });

  it("caps a discount so the total never goes below zero", () => {
    const bill = calculateBill(
      [{ quantity: 1, unitPricePaise: 18000, taxRateBps: 500 }],
      exclusive,
      { type: "flat", value: 999999 },
    );
    expect(bill.discountPaise).toBe(18900);
    expect(bill.totalPaise).toBe(0);
  });
});
