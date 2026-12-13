import { HttpResourceRef } from '@angular/common/http';
import { effect, linkedSignal, WritableSignal } from '@angular/core';

import { Receipt } from '../api/models';

export const POLL_MS = 2000;

/** Whether a Receipt is still being read, so that its status will change by itself. */
export function isUnfinished({ status }: Pick<Receipt, 'status'>): boolean {
  return status === 'pending' || status === 'processing';
}

/**
 * The answer to show for a resource whose content changes by itself, fetched again every
 * `POLL_MS` for as long as that answer is unfinished. Call it from a component field initializer.
 *
 * The resource drops its value when a fetch fails, and one failed poll should not blank the page:
 * the last answer for the same `key` stays, and the retries go on. A 404 does drop it: what was
 * asked for is gone.
 */
export function pollWhileUnfinished<T>(
  resource: HttpResourceRef<T | undefined>,
  { key, unfinished }: { key: () => string; unfinished: (value: T) => boolean },
): WritableSignal<T | undefined> {
  const shown = linkedSignal<{ key: string; fetched: T | undefined; gone: boolean }, T | undefined>(
    {
      source: () => ({
        key: key(),
        // value() throws while the resource is in error, so always ask hasValue() first.
        fetched: resource.hasValue() ? resource.value() : undefined,
        gone: resource.statusCode() === 404,
      }),
      computation: ({ key, fetched, gone }, previous) => {
        if (fetched || gone) return fetched;
        return previous?.source.key === key ? previous.value : undefined;
      },
    },
  );

  // Each answer schedules the next fetch, so requests never overlap. The cleanup cancels the
  // timer when anything read here changes and when the user leaves the page.
  effect((onCleanup) => {
    const value = shown();
    if (value === undefined || !unfinished(value) || resource.isLoading()) return;
    const timer = setTimeout(() => resource.reload(), POLL_MS);
    onCleanup(() => clearTimeout(timer));
  });

  return shown;
}
