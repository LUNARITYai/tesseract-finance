import { Component, DestroyRef, inject, signal } from '@angular/core';
import { form, FormRoot } from '@angular/forms/signals';
import { Router } from '@angular/router';

import { ExpensesService } from '../api/expenses';

import { injectLookup } from '../api/lookup';
import { ExpenseCreate } from '../api/models';
import { ApiError } from '../shared/api-error';
import { DEFAULT_CURRENCY } from '../shared/expense-rules';
import { sendFromForm } from '../shared/send-from-form';
import { ExpenseDraft, expenseSchema, FullExpenseFields, valuesOf } from './full-expense-fields';

/** The date here and now, as a date input spells it. `toISOString` would give the UTC one. */
function today(): string {
  const now = new Date();
  const twoDigits = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${twoDigits(now.getMonth() + 1)}-${twoDigits(now.getDate())}`;
}

function blankDraft(): ExpenseDraft {
  return {
    amount: '',
    currency: DEFAULT_CURRENCY,
    date: today(),
    description: '',
    sourceUrl: '',
    isPlanned: false,
    categoryId: '',
    tagIds: [],
  };
}

/** The POST body: the required fields, and the optional ones only when set. */
function bodyOf(draft: ExpenseDraft): ExpenseCreate {
  const { amount, currency, date, ...optional } = valuesOf(draft);
  const { description, source_url, is_planned, category_id, tag_ids } = optional;
  return {
    amount,
    currency,
    date,
    ...(description && { description }),
    ...(source_url && { source_url }),
    ...(is_planned && { is_planned }),
    ...(category_id && { category_id }),
    ...(tag_ids.length && { tag_ids }),
  };
}

/** Records an Expense by hand. */
@Component({
  selector: 'app-expense-new',
  imports: [ApiError, FormRoot, FullExpenseFields],
  templateUrl: './expense-new.html',
})
export class ExpenseNew {
  private readonly expenses = inject(ExpensesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly lookup = injectLookup();

  private readonly model = signal(blankDraft());
  protected readonly expenseForm = form(this.model, expenseSchema, {
    submission: { action: () => this.create() },
  });

  private create() {
    const request = this.expenses.create(bodyOf(this.model()));
    return sendFromForm(request, this.destroyRef, (expense) => {
      // In place of the form, so that Back does not lead to a blank one.
      void this.router.navigate(['/expenses', expense.id], { replaceUrl: true });
    });
  }
}
