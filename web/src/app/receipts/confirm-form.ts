import {
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  output,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { form, FormField, FormRoot, maxLength, pattern, required } from '@angular/forms/signals';
import { firstValueFrom } from 'rxjs';

import { errorMessage } from '../api/error-message';
import { injectLookup } from '../api/lookup';
import { Expense, Receipt, ReceiptConfirm } from '../api/models';
import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';
import { CategorySelect } from '../shared/category-select';
import { TagSelect } from '../shared/tag-select';

/** What the API assumes when no currency is sent. */
const DEFAULT_CURRENCY = 'PLN';
/** What the API accepts: above 0, up to ten digits before the point and two after it. */
const AMOUNT = /^\s*(?=[\d.]*[1-9])\d{1,10}(\.\d{1,2})?\s*$/;

/** What the fields hold before the user touches them. */
function seedOf({ ocr_metadata }: Receipt) {
  const extraction = ocr_metadata?.extraction;
  return {
    amount: extraction?.amount ?? '',
    date: extraction?.date ?? '',
    currency: extraction?.currency ?? DEFAULT_CURRENCY,
    categoryId: '',
    tagIds: [] as string[],
    description: '',
  };
}

type Fields = ReturnType<typeof seedOf>;

/**
 * The Confirm request: amount, date and currency only where they differ from the Extraction or
 * it lacks them, and the optional fields only when set. A blank field is left to the Extraction.
 */
function bodyOf(fields: Fields, { ocr_metadata }: Receipt): ReceiptConfirm {
  const extraction = ocr_metadata?.extraction;
  const amount = fields.amount.trim();
  const currency = fields.currency.trim().toUpperCase();
  const description = fields.description.trim();
  const body: ReceiptConfirm = {};
  if (amount && amount !== extraction?.amount) body.amount = amount;
  if (fields.date && fields.date !== extraction?.date) body.date = fields.date;
  if (currency && currency !== extraction?.currency) body.currency = currency;
  if (fields.categoryId) body.category_id = fields.categoryId;
  if (fields.tagIds.length) body.tag_ids = fields.tagIds;
  if (description) body.description = description;
  return body;
}

/** Confirms a read Receipt into an Expense, correcting what was read. */
@Component({
  selector: 'app-confirm-form',
  imports: [ApiError, CategorySelect, FormField, FormRoot, TagSelect],
  templateUrl: './confirm-form.html',
})
export class ConfirmForm {
  readonly receipt = input.required<Receipt>();

  /** The Expense the Confirm created. */
  readonly confirmed = output<Expense>();

  private readonly receipts = inject(ReceiptsService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly lookup = injectLookup();

  private readonly receiptId = computed(() => this.receipt().id);
  /** Seeded once per Receipt, so fetching it again does not wipe what the user typed. */
  private readonly model = linkedSignal<string, Fields>({
    source: this.receiptId,
    computation: () => seedOf(untracked(this.receipt)),
  });
  protected readonly confirmForm = form(
    this.model,
    (path) => {
      // A value the Extraction has may be left blank: the API takes it from there.
      required(path.amount, {
        when: () => !this.receipt().ocr_metadata?.extraction.amount,
        message: 'Amount is required',
      });
      required(path.date, {
        when: () => !this.receipt().ocr_metadata?.extraction.date,
        message: 'Date is required',
      });
      required(path.currency, {
        when: () => !this.receipt().ocr_metadata?.extraction.currency,
        message: 'Currency is required',
      });
      pattern(path.amount, AMOUNT, {
        message: 'Amount is a number above 0 with at most two decimals, such as 12.50',
      });
      pattern(path.currency, /^\s*([A-Za-z]{3})?\s*$/, { message: 'Currency is three letters' });
      maxLength(path.description, 500, { message: 'Description is at most 500 characters' });
    },
    { submission: { action: () => this.confirm() } },
  );

  /** A rejected Confirm comes back as an error on the form, gone at the next edit. */
  private async confirm() {
    const receipt = this.receipt();
    const request = this.receipts.confirm(receipt.id, bodyOf(this.model(), receipt));
    try {
      // Leaving the page aborts the request, so its answer cannot land on another Receipt.
      const expense = await firstValueFrom(request.pipe(takeUntilDestroyed(this.destroyRef)), {
        defaultValue: null,
      });
      if (expense) this.confirmed.emit(expense);
      return undefined;
    } catch (error) {
      return { kind: 'server', message: errorMessage(error) };
    }
  }
}
