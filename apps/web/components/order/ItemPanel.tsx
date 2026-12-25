"use client";

import type { MenuCategoryView, OrderItemView } from "../../lib/api";
import { menuItemQuantity, visibleMenuCategories } from "../../lib/order-screen";
import { EmptyState } from "../EmptyState";
import { Field } from "../Field";
import { ItemCard } from "./ItemCard";

type ItemPanelProps = {
  categories: MenuCategoryView[];
  categoryId: string;
  search: string;
  items: OrderItemView[];
  busy: boolean;
  onSearch: (value: string) => void;
  onIncrease: (menuItemId: string) => void;
  onDecrease: (menuItemId: string) => void;
};

export function ItemPanel({
  categories,
  categoryId,
  search,
  items,
  busy,
  onSearch,
  onIncrease,
  onDecrease,
}: ItemPanelProps) {
  const visible = visibleMenuCategories(categories, categoryId, search);

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col">
      <Field
        label="Search items"
        value={search}
        onChange={(event) => onSearch(event.target.value)}
        autoComplete="off"
      />
      <div className="mt-3 min-h-0 flex-1 overflow-y-auto pb-2">
        {visible.length === 0 ? (
          <EmptyState message="No items match this search." />
        ) : (
          visible.map((category) => (
            <div key={category.id} className="mb-4">
              <h2 className="mb-2 text-xl font-semibold text-ink">
                {category.name}
              </h2>
              <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {category.items.map((item) => (
                  <ItemCard
                    key={item.id}
                    item={item}
                    quantity={menuItemQuantity(items, item.id)}
                    busy={busy}
                    layout="grid"
                    onIncrease={() => onIncrease(item.id)}
                    onDecrease={() => onDecrease(item.id)}
                  />
                ))}
              </div>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
