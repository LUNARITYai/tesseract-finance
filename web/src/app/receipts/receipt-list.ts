import { DatePipe } from '@angular/common';
import { Component, inject, linkedSignal, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';

import { ReceiptQuery, ReceiptStatus } from '../api/models';
import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';
import { ConfirmDelete } from '../shared/confirm-delete';
import { Pager } from '../shared/pager';
import { leavePagesPastTheEnd, PAGE_SIZE } from '../shared/paging';
import { isUnfinished, pollWhileUnfinished } from '../shared/poll';
import { ReceiptUpload } from './receipt-upload';

@Component({
  selector: 'app-receipt-list',
  imports: [ApiError, ConfirmDelete, DatePipe, FormField, Pager, ReceiptUpload, RouterLink],
  templateUrl: './receipt-list.html',
})
export class ReceiptList {
  protected readonly pageSize = PAGE_SIZE;
  protected readonly statuses: ReceiptStatus[] = ['pending', 'processing', 'done', 'failed'];

  /** The filter selects. `''` means "any". */
  private readonly filters = signal({ status: '' as ReceiptStatus | '', confirmed: '' });
  protected readonly filterForm = form(this.filters);

  /** Goes back to the first page whenever a filter changes. */
  protected readonly offset = linkedSignal({ source: this.filters, computation: () => 0 });

  private readonly service = inject(ReceiptsService);
  /** Bumped to fetch the page again, abandoning any fetch already on its way. */
  private readonly revision = signal(0);
  protected readonly receipts = this.service.list(() => {
    this.revision();
    return this.query();
  });

  /** The page on screen: it outlives a failed poll, but not a change of filter or page. */
  protected readonly page = pollWhileUnfinished(this.receipts, {
    key: () => JSON.stringify(this.query()),
    unfinished: ({ items }) => items.some(isUnfinished),
  });

  /** Ids of the Receipts with a DELETE on its way. */
  protected readonly deleting = signal<ReadonlySet<string>>(new Set());
  protected readonly deleteError = signal<unknown>(undefined);

  constructor() {
    // Deletes can leave the current page past the end.
    leavePagesPastTheEnd(this.receipts, (offset) => this.offset.set(offset));
  }

  protected delete(id: string): void {
    this.deleteError.set(undefined);
    this.deleting.update((ids) => new Set(ids).add(id));
    const done = () =>
      this.deleting.update((ids) => new Set([...ids].filter((other) => other !== id)));
    this.service.delete(id).subscribe({
      next: () => {
        done();
        this.refreshWithout(id);
      },
      error: (error: unknown) => {
        done();
        this.deleteError.set(error);
      },
    });
  }

  /**
   * Drops the row, then fetches the page again. Not with `reload()`, which does nothing while a
   * fetch is in flight, and that fetch may still list the deleted Receipt.
   */
  private refreshWithout(id: string): void {
    this.page.update(
      (page) =>
        page && {
          ...page,
          items: page.items.filter((receipt) => receipt.id !== id),
          total: page.total - 1,
        },
    );
    this.revision.update((revision) => revision + 1);
  }

  protected filtered(): boolean {
    const { status, confirmed } = this.filters();
    return status !== '' || confirmed !== '';
  }

  private query(): ReceiptQuery {
    const { status, confirmed } = this.filters();
    return {
      limit: PAGE_SIZE,
      offset: this.offset(),
      ...(status && { status }),
      ...(confirmed && { confirmed: confirmed === 'true' }),
    };
  }
}
