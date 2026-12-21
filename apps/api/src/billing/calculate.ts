export type BillCalcItem = {
  quantity: number;
  unitPricePaise: number;
  taxRateBps: number;
};

export type DiscountInput = {
  type: "flat" | "percent";
  value: number;
} | null;

export type TaxBreakupLine = {
  taxRateBps: number;
  taxPaise: number;
  partAName: string;
  partAPaise: number;
  partBName: string;
  partBPaise: number;
};

export type BillCalculation = {
  subtotalPaise: number;
  taxPaise: number;
  discountPaise: number;
  roundingPaise: number;
  totalPaise: number;
  taxBreakup: TaxBreakupLine[];
};

export type BillCalcSettings = {
  pricesIncludeTax: boolean;
  roundToWholeRupee: boolean;
  taxPartAName: string;
  taxPartBName: string;
};

/** Half-up division for positive integers. */
export function halfUpDiv(numerator: number, denominator: number): number {
  return Math.trunc((numerator + Math.trunc(denominator / 2)) / denominator);
}

function lineAmountPaise(item: BillCalcItem): number {
  return item.quantity * item.unitPricePaise;
}

function taxForLine(
  linePaise: number,
  taxRateBps: number,
  pricesIncludeTax: boolean,
): { taxablePaise: number; taxPaise: number } {
  if (taxRateBps === 0) {
    return { taxablePaise: linePaise, taxPaise: 0 };
  }
  if (pricesIncludeTax) {
    const taxablePaise = halfUpDiv(linePaise * 10000, 10000 + taxRateBps);
    return { taxablePaise, taxPaise: linePaise - taxablePaise };
  }
  return {
    taxablePaise: linePaise,
    taxPaise: halfUpDiv(linePaise * taxRateBps, 10000),
  };
}

function splitTax(taxPaise: number): { partAPaise: number; partBPaise: number } {
  const partAPaise = Math.trunc(taxPaise / 2);
  return { partAPaise, partBPaise: taxPaise - partAPaise };
}

function discountPaiseFor(
  grossPaise: number,
  discount: DiscountInput,
): number {
  if (!discount || discount.value <= 0 || grossPaise <= 0) {
    return 0;
  }
  const raw =
    discount.type === "flat"
      ? discount.value
      : halfUpDiv(grossPaise * discount.value, 100);
  return Math.min(grossPaise, Math.max(0, raw));
}

function roundToRupee(amountPaise: number): {
  totalPaise: number;
  roundingPaise: number;
} {
  const remainder = amountPaise % 100;
  if (remainder === 0) {
    return { totalPaise: amountPaise, roundingPaise: 0 };
  }
  const roundUp = remainder >= 50;
  const totalPaise = roundUp
    ? amountPaise + (100 - remainder)
    : amountPaise - remainder;
  return { totalPaise, roundingPaise: totalPaise - amountPaise };
}

/**
 * Calculate a bill in integer paise.
 * Tax is rounded half-up once per item line, then grouped by rate.
 */
export function calculateBill(
  items: BillCalcItem[],
  settings: BillCalcSettings,
  discount: DiscountInput = null,
): BillCalculation {
  let subtotalPaise = 0;
  let taxPaise = 0;
  const taxByRate = new Map<number, number>();

  for (const item of items) {
    const line = lineAmountPaise(item);
    const taxed = taxForLine(line, item.taxRateBps, settings.pricesIncludeTax);
    subtotalPaise += taxed.taxablePaise;
    taxPaise += taxed.taxPaise;
    taxByRate.set(
      item.taxRateBps,
      (taxByRate.get(item.taxRateBps) ?? 0) + taxed.taxPaise,
    );
  }

  const grossPaise = settings.pricesIncludeTax
    ? items.reduce((sum, item) => sum + lineAmountPaise(item), 0)
    : subtotalPaise + taxPaise;
  const discountPaise = discountPaiseFor(grossPaise, discount);
  const afterDiscount = grossPaise - discountPaise;
  const rounded = settings.roundToWholeRupee
    ? roundToRupee(afterDiscount)
    : { totalPaise: afterDiscount, roundingPaise: 0 };

  const taxBreakup = [...taxByRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([taxRateBps, rateTaxPaise]) => {
      const split = splitTax(rateTaxPaise);
      return {
        taxRateBps,
        taxPaise: rateTaxPaise,
        partAName: settings.taxPartAName,
        partAPaise: split.partAPaise,
        partBName: settings.taxPartBName,
        partBPaise: split.partBPaise,
      };
    });

  return {
    subtotalPaise,
    taxPaise,
    discountPaise,
    roundingPaise: rounded.roundingPaise,
    totalPaise: rounded.totalPaise,
    taxBreakup,
  };
}
