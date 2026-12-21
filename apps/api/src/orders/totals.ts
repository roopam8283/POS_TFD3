export type TotalsItem = {
  quantity: number;
  unitPricePaise: number;
  taxRateBps: number;
};

export type OrderTotals = {
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
};

export function lineAmountPaise(
  quantity: number,
  unitPricePaise: number,
): number {
  return quantity * unitPricePaise;
}

/** Half-up tax in integer paise. 10000 basis points = 100%. */
export function taxPaise(linePaise: number, taxRateBps: number): number {
  return Math.trunc((linePaise * taxRateBps + 5000) / 10000);
}

export function orderTotals(items: TotalsItem[]): OrderTotals {
  let subtotalPaise = 0;
  let taxTotalPaise = 0;

  for (const item of items) {
    const line = lineAmountPaise(item.quantity, item.unitPricePaise);
    subtotalPaise += line;
    taxTotalPaise += taxPaise(line, item.taxRateBps);
  }

  return {
    subtotalPaise,
    taxPaise: taxTotalPaise,
    totalPaise: subtotalPaise + taxTotalPaise,
  };
}
