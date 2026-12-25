"use client";

import type { MenuCategoryView } from "../../lib/api";
import {
  ALL_CATEGORY_ID,
  allItemCount,
  categoryItemCount,
} from "../../lib/order-screen";

type CategoryPanelProps = {
  categories: MenuCategoryView[];
  categoryId: string;
  searchActive: boolean;
  onSelect: (categoryId: string) => void;
};

function CategoryButton({
  id,
  name,
  count,
  active,
  compact,
  onSelect,
}: {
  id: string;
  name: string;
  count: number;
  active: boolean;
  compact: boolean;
  onSelect: (categoryId: string) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      aria-label={`${name}, ${count} ${count === 1 ? "item" : "items"}`}
      className={`min-h-11 shrink-0 rounded-card text-left ${
        compact ? "px-3 py-2" : "w-full px-3 py-3"
      } ${active ? "bg-accent text-on-accent" : "bg-surface text-ink shadow-card"}`}
      onClick={() => onSelect(id)}
    >
      <span className={`block font-medium ${compact ? "text-base" : "text-lg"}`}>
        {name}
      </span>
      <span className={`block ${compact ? "text-sm" : "text-base"} ${active ? "text-on-accent" : "text-muted"}`}>
        {count} {count === 1 ? "item" : "items"}
      </span>
    </button>
  );
}

export function CategoryPanel({
  categories,
  categoryId,
  searchActive,
  onSelect,
}: CategoryPanelProps) {
  const buttons = [
    {
      id: ALL_CATEGORY_ID,
      name: "All",
      count: allItemCount(categories),
    },
    ...categories.map((category) => ({
      id: category.id,
      name: category.name,
      count: categoryItemCount(category),
    })),
  ];

  return (
    <>
      <nav
        aria-label="Menu categories"
        className="flex gap-2 overflow-x-auto border-b border-line pb-2 md:hidden"
      >
        {buttons.map((button) => (
          <CategoryButton
            key={button.id}
            {...button}
            compact
            active={!searchActive && categoryId === button.id}
            onSelect={onSelect}
          />
        ))}
      </nav>
      <nav
        aria-label="Menu categories"
        className="hidden min-h-0 w-28 shrink-0 flex-col gap-2 overflow-y-auto border-r border-line pr-2 md:flex lg:w-52"
      >
        {buttons.map((button) => (
          <CategoryButton
            key={button.id}
            {...button}
            compact={false}
            active={!searchActive && categoryId === button.id}
            onSelect={onSelect}
          />
        ))}
      </nav>
    </>
  );
}
