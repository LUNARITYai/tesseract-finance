/** The page math of the `limit`/`offset` lists. */
import { HttpResourceRef } from '@angular/common/http';
import { effect, untracked } from '@angular/core';

export const PAGE_SIZE = 20;

/** Where Previous and Next lead from `offset`; `null` where there is no such page. */
export function neighbourOffsets(offset: number, limit: number, total: number) {
  return {
    previous: offset > 0 ? Math.max(0, offset - limit) : null,
    next: offset + limit < total ? offset + limit : null,
  };
}

/**
 * Calls `goTo` with the offset of the last page when the list answers with a page past the end,
 * as after deletes or from an old URL. Call it from a component constructor.
 */
export function leavePagesPastTheEnd(
  list: HttpResourceRef<
    { items: unknown[]; total: number; limit: number; offset: number } | undefined
  >,
  goTo: (offset: number) => void,
): void {
  effect(() => {
    // value() throws while the resource is in error, so always ask hasValue() first.
    if (!list.hasValue()) return;
    const { items, total, limit, offset } = list.value()!;
    if (items.length || offset === 0) return;
    const lastOffset = Math.max(0, Math.ceil(total / limit) - 1) * limit;
    untracked(() => goTo(lastOffset));
  });
}
