import { describe, expect, it } from "vitest";
import type { MenuCategoryView, OrderItemView, OrderView } from "./api";
import {
  ALL_CATEGORY_ID,
  allItemCount,
  categoryItemCount,
  displayOrderTotals,
  lineForCardDecrease,
  menuItemQuantity,
  orderItemCount,
  orderPlaceLabel,
  primaryOrderAction,
  visibleMenuCategories,
  waiterLabel,
} from "./order-screen";

const categories: MenuCategoryView[] = [
  {
    id: "starters",
    name: "Starters",
    sortOrder: 1,
    items: [
      {
        id: "soup",
        name: "Tomato Soup",
        pricePaise: 12000,
        taxRateBps: 500,
        kitchenStation: "kitchen",
        isSoldOut: false,
      },
      {
        id: "pakora",
        name: "Paneer Pakora",
        pricePaise: 18000,
        taxRateBps: 500,
        kitchenStation: "kitchen",
        isSoldOut: true,
      },
    ],
  },
  {
    id: "mains",
    name: "Mains",
    sortOrder: 2,
    items: [
      {
        id: "dal",
        name: "Dal Tadka",
        pricePaise: 22000,
        taxRateBps: 500,
        kitchenStation: "kitchen",
        isSoldOut: false,
      },
    ],
  },
];

function line(
  partial: Partial<OrderItemView> & Pick<OrderItemView, "id" | "menuItemId">,
): OrderItemView {
  return {
    itemName: "Item",
    quantity: 1,
    unitPricePaise: 10000,
    taxRateBps: 500,
    batchNumber: 1,
    sentToKitchen: false,
    note: null,
    ...partial,
  };
}

describe("order screen menu helpers", () => {
  it("counts items in one category and across All", () => {
    expect(categoryItemCount(categories[0]!)).toBe(2);
    expect(allItemCount(categories)).toBe(3);
  });

  it("shows every category when All is selected", () => {
    const visible = visibleMenuCategories(categories, ALL_CATEGORY_ID, "");
    expect(visible.map((category) => category.id)).toEqual(["starters", "mains"]);
  });

  it("filters to the selected category", () => {
    const visible = visibleMenuCategories(categories, "mains", "");
    expect(visible).toHaveLength(1);
    expect(visible[0]?.items.map((item) => item.id)).toEqual(["dal"]);
  });

  it("searches item names live across categories", () => {
    const visible = visibleMenuCategories(categories, "mains", "paneer");
    expect(visible).toHaveLength(1);
    expect(visible[0]?.id).toBe("starters");
    expect(visible[0]?.items[0]?.name).toBe("Paneer Pakora");
  });
});

describe("order screen quantity and totals", () => {
  const items: OrderItemView[] = [
    line({ id: "a", menuItemId: "dal", quantity: 2, sentToKitchen: true }),
    line({ id: "b", menuItemId: "dal", quantity: 1, sentToKitchen: false }),
    line({ id: "c", menuItemId: "soup", quantity: 3 }),
  ];

  it("sums card quantity across sent and unsent lines of the same item", () => {
    expect(menuItemQuantity(items, "dal")).toBe(3);
    expect(menuItemQuantity(items, "soup")).toBe(3);
    expect(menuItemQuantity(items, "missing")).toBe(0);
    expect(orderItemCount(items)).toBe(6);
  });

  it("decreases the unsent line first when a card minus is tapped", () => {
    expect(lineForCardDecrease(items, "dal")?.id).toBe("b");
    expect(lineForCardDecrease(items, "soup")?.id).toBe("c");
  });

  it("falls back to a sent line when no unsent line remains", () => {
    const sentOnly = items.filter((item) => item.id === "a");
    expect(lineForCardDecrease(sentOnly, "dal")?.id).toBe("a");
  });

  it("uses server totals in paise without recalculating tax", () => {
    const totals: OrderView["totals"] = {
      subtotalPaise: 54000,
      taxPaise: 2700,
      totalPaise: 56700,
    };
    expect(displayOrderTotals(totals)).toEqual(totals);
  });
});

describe("order screen labels and primary action", () => {
  it("shows the signed-in waiter only when they opened the order", () => {
    expect(waiterLabel("user-1", "user-1", "Asha")).toBe("Asha");
    expect(waiterLabel("user-2", "user-1", "Asha")).toBe(
      "Opened by another staff member",
    );
  });

  it("labels table, room, and stall places", () => {
    expect(
      orderPlaceLabel(
        { tableId: "t1", roomNumber: null, orderNumber: "12" },
        "T4",
      ),
    ).toBe("T4");
    expect(
      orderPlaceLabel(
        { tableId: null, roomNumber: "204", orderNumber: "12" },
        null,
      ),
    ).toBe("Room 204");
    expect(
      orderPlaceLabel(
        { tableId: null, roomNumber: null, orderNumber: "12" },
        null,
      ),
    ).toBe("Token 12");
  });

  it("makes Send KOT primary while any line is unsent, and Bill primary when every line is sent", () => {
    const unsent = [line({ id: "a", menuItemId: "dal", sentToKitchen: false })];
    const sent = [line({ id: "a", menuItemId: "dal", sentToKitchen: true })];
    expect(primaryOrderAction(unsent, null)).toBe("send");
    expect(primaryOrderAction(sent, null)).toBe("bill");
    expect(primaryOrderAction(sent, "stay-1")).toBe("send");
    expect(primaryOrderAction([], null)).toBe("send");
  });
});
