import { DecimalPipe } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Expense } from '../api/models';
import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';
import { isUnfinished, pollWhileUnfinished } from '../shared/poll';
import { ConfirmForm } from './confirm-form';
import { ReceiptPhoto } from './receipt-photo';

@Component({
  selector: 'app-receipt-detail',
  imports: [ApiError, ConfirmForm, DecimalPipe, ReceiptPhoto, RouterLink],
  templateUrl: './receipt-detail.html',
})
export class ReceiptDetail {
  /** From the `:id` route parameter. */
  readonly id = input.required<string>();

  protected readonly request = inject(ReceiptsService).get(this.id);

  /** The Receipt as last fetched, refetched while it is being read. */
  protected readonly receipt = pollWhileUnfinished(this.request, {
    key: () => this.id(),
    unfinished: isUnfinished,
  });
  protected readonly isUnfinished = isUnfinished;

  /** Marks the Receipt on screen as confirmed, without fetching it again. */
  protected showConfirmed(expense: Expense): void {
    const receipt = this.receipt();
    if (receipt) this.request.set({ ...receipt, expense_id: expense.id, confirmed: true });
  }
}
