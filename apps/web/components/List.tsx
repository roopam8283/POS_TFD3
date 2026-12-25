"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "./Button";
import { EmptyState } from "./EmptyState";

export function List<T>({
  items,
  pageSize = 50,
  empty,
  renderItem,
}: {
  items: T[];
  pageSize?: number;
  empty: string;
  renderItem: (item: T) => ReactNode;
}) {
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(items.length / pageSize));
  const visible = useMemo(
    () => items.slice(page * pageSize, page * pageSize + pageSize),
    [items, page, pageSize],
  );

  if (items.length === 0) {
    return <EmptyState message={empty} />;
  }

  return (
    <div className="space-y-3">
      {visible.map((item, index) => (
        <div key={index}>{renderItem(item)}</div>
      ))}
      {items.length > pageSize ? (
        <div className="flex gap-3">
          <Button
            variant="secondary"
            disabled={page === 0}
            onClick={() => setPage((current) => Math.max(0, current - 1))}
          >
            Previous
          </Button>
          <Button
            variant="secondary"
            disabled={page >= pages - 1}
            onClick={() => setPage((current) => Math.min(pages - 1, current + 1))}
          >
            Next
          </Button>
        </div>
      ) : null}
    </div>
  );
}
