import { DatePipe } from '@angular/common';
import { Component, effect, inject, linkedSignal, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';

import { ReceiptQuery, ReceiptStatus } from '../api/models';
import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';
import { ConfirmDelete } from '../shared/confirm-delete';
import { Pager } from '../shared/pager';
import { ReceiptUpload } from './receipt-upload';

const PAGE_SIZE = 20;
const POLL_MS = 2000;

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
  protected readonly receipts = this.service.list(() => this.query());

  /** Ids of the Receipts with a DELETE on its way. */
  protected readonly deleting = signal<ReadonlySet<string>>(new Set());
  protected readonly deleteError = signal<unknown>(undefined);

  constructor() {
    // Deletes can leave the current page past the end: show the last page instead.
    effect(() => {
      if (!this.receipts.hasValue()) return;
      const { items, total, offset } = this.receipts.value();
      if (!items.length && offset > 0) {
        this.offset.set(Math.max(0, Math.ceil(total / PAGE_SIZE) - 1) * PAGE_SIZE);
      }
    });

    // Each answer with an unfinished row schedules the next fetch.
    effect((onCleanup) => {
      if (this.receipts.status() !== 'resolved' || !this.receipts.hasValue()) return;
      const unfinished = this.receipts
        .value()
        .items.some(({ status }) => status === 'pending' || status === 'processing');
      if (!unfinished) return;
      const timer = setTimeout(() => this.receipts.reload(), POLL_MS);
      onCleanup(() => clearTimeout(timer));
    });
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
   * Drops the row, then fetches the page again. Setting the value first matters: `reload()` alone
   * does nothing while a poll is in flight, and that poll may still list the deleted Receipt.
   */
  private refreshWithout(id: string): void {
    if (this.receipts.hasValue()) {
      this.receipts.update(
        (page) => page && { ...page, items: page.items.filter((receipt) => receipt.id !== id) },
      );
    }
    this.receipts.reload();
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
