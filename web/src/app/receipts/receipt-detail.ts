import { DecimalPipe } from '@angular/common';
import { Component, effect, inject, input, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Expense, Receipt } from '../api/models';
import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';
import { ConfirmForm } from './confirm-form';

const POLL_MS = 2000;

@Component({
  selector: 'app-receipt-detail',
  imports: [ApiError, ConfirmForm, DecimalPipe, RouterLink],
  templateUrl: './receipt-detail.html',
})
export class ReceiptDetail {
  /** From the `:id` route parameter. */
  readonly id = input.required<string>();

  protected readonly request = inject(ReceiptsService).get(this.id);

  /**
   * The Receipt as last fetched. The resource drops its value when a fetch fails, and one failed
   * poll should not blank the page. A 404 does: the Receipt is gone.
   */
  protected readonly receipt = linkedSignal<
    { id: string; fetched: Receipt | undefined; gone: boolean },
    Receipt | undefined
  >({
    source: () => ({
      id: this.id(),
      // value() throws while the resource is in error, so always ask hasValue() first.
      fetched: this.request.hasValue() ? this.request.value() : undefined,
      gone: this.request.statusCode() === 404,
    }),
    computation: ({ id, fetched, gone }, previous) => {
      if (fetched || gone) return fetched;
      return previous?.source.id === id ? previous.value : undefined;
    },
  });

  /** Marks the Receipt on screen as confirmed, without fetching it again. */
  protected showConfirmed(expense: Expense): void {
    const receipt = this.receipt();
    if (receipt) this.request.set({ ...receipt, expense_id: expense.id, confirmed: true });
  }

  constructor() {
    // Each answer schedules the next fetch, so requests never overlap. The cleanup cancels the
    // timer when anything read here changes and when the user leaves the page.
    effect((onCleanup) => {
      const status = this.receipt()?.status;
      if (status !== 'pending' && status !== 'processing') return;
      if (this.request.isLoading()) return;
      const timer = setTimeout(() => this.request.reload(), POLL_MS);
      onCleanup(() => clearTimeout(timer));
    });
  }
}
