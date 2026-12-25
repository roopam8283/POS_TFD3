import type { MenuCategoryView, OrderItemView, OrderView } from "./api";

export const ALL_CATEGORY_ID = "all";

export function categoryItemCount(category: MenuCategoryView): number {
  return category.items.length;
}

export function allItemCount(categories: MenuCategoryView[]): number {
  return categories.reduce((sum, category) => sum + category.items.length, 0);
}

/** Filter menu items by category and live name search. Search ignores the selected category, matching the previous screen. */
export function visibleMenuCategories(
  categories: MenuCategoryView[],
  categoryId: string,
  search: string,
): MenuCategoryView[] {
  const query = search.trim().toLowerCase();
  return categories
    .filter((category) => {
      if (query) {
        return true;
      }
      if (!categoryId || categoryId === ALL_CATEGORY_ID) {
        return true;
      }
      return category.id === categoryId;
    })
    .map((category) => ({
      ...category,
      items: category.items.filter((item) =>
        query ? item.name.toLowerCase().includes(query) : true,
      ),
    }))
    .filter((category) => category.items.length > 0);
}

export function menuItemQuantity(
  items: OrderItemView[],
  menuItemId: string,
): number {
  return items
    .filter((item) => item.menuItemId === menuItemId)
    .reduce((sum, item) => sum + item.quantity, 0);
}

/** Prefer an unsent line when decreasing from an item card. */
export function lineForCardDecrease(
  items: OrderItemView[],
  menuItemId: string,
): OrderItemView | null {
  const matching = items.filter((item) => item.menuItemId === menuItemId);
  return (
    matching.find((item) => !item.sentToKitchen) ??
    matching.find((item) => item.sentToKitchen) ??
    null
  );
}

export function waiterLabel(
  openedByUserId: string,
  signedInUserId: string,
  signedInName: string,
): string {
  if (openedByUserId === signedInUserId) {
    return signedInName;
  }
  return "Opened by another staff member";
}

export function hasUnsentItems(items: OrderItemView[]): boolean {
  return items.some((item) => !item.sentToKitchen);
}

export function primaryOrderAction(
  items: OrderItemView[],
  stayId: string | null,
): "send" | "bill" {
  if (stayId) {
    return "send";
  }
  if (items.length > 0 && !hasUnsentItems(items)) {
    return "bill";
  }
  return "send";
}

export function orderPlaceLabel(
  order: Pick<OrderView, "tableId" | "roomNumber" | "orderNumber">,
  tableName: string | null,
): string {
  if (order.roomNumber) {
    return `Room ${order.roomNumber}`;
  }
  if (order.tableId && tableName) {
    return tableName;
  }
  if (!order.tableId) {
    return `Token ${order.orderNumber}`;
  }
  return `Order ${order.orderNumber}`;
}

export function orderItemCount(items: OrderItemView[]): number {
  return items.reduce((sum, item) => sum + item.quantity, 0);
}

export function displayOrderTotals(totals: OrderView["totals"]): {
  subtotalPaise: number;
  taxPaise: number;
  totalPaise: number;
} {
  return {
    subtotalPaise: totals.subtotalPaise,
    taxPaise: totals.taxPaise,
    totalPaise: totals.totalPaise,
  };
}
