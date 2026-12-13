import {
  Component,
  computed,
  DestroyRef,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { form, FormRoot } from '@angular/forms/signals';

import { ExpensesService } from '../api/expenses';
import { injectLookup } from '../api/lookup';
import { Expense, ExpenseUpdate } from '../api/models';
import { ApiError } from '../shared/api-error';
import { sendFromForm } from '../shared/send-from-form';
import { ExpenseDraft, expenseSchema, FullExpenseFields, apiValuesOf } from './full-expense-fields';

/** What the fields hold before the user touches them. `''` stands for no value. */
function draftOf(expense: Expense): ExpenseDraft {
  return {
    amount: expense.amount,
    currency: expense.currency,
    date: expense.date,
    description: expense.description ?? '',
    sourceUrl: expense.source_url ?? '',
    isPlanned: expense.is_planned,
    categoryId: expense.category_id ?? '',
    tagIds: expense.tags.map((tag) => tag.id),
  };
}

/** The PATCH body: only what differs from the Expense. */
function changesOf(draft: ExpenseDraft, expense: Expense): ExpenseUpdate {
  const before: Record<string, unknown> = apiValuesOf(draftOf(expense));
  return Object.fromEntries(
    Object.entries(apiValuesOf(draft)).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]),
    ),
  );
}

/** Corrects an Expense. */
@Component({
  selector: 'app-expense-form',
  imports: [ApiError, FormRoot, FullExpenseFields],
  templateUrl: './expense-form.html',
})
export class ExpenseForm {
  readonly expense = input.required<Expense>();

  /** The Expense as the API saved it. Pass it back as `expense`. */
  readonly saved = output<Expense>();

  private readonly expenses = inject(ExpensesService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly lookup = injectLookup();

  private readonly model = linkedSignal(() => draftOf(this.expense()));
  protected readonly expenseForm = form(this.model, expenseSchema, {
    submission: { action: () => this.save() },
  });

  protected readonly changed = computed(
    () => Object.keys(changesOf(this.model(), this.expense())).length > 0,
  );
  /** Whether a save has succeeded on this visit. */
  protected readonly hasSaved = signal(false);

  private async save() {
    const expense = this.expense();
    const body = changesOf(this.model(), expense);
    if (!Object.keys(body).length) return undefined;
    return sendFromForm(this.expenses.update(expense.id, body), this.destroyRef, (saved) => {
      this.hasSaved.set(true);
      this.saved.emit(saved);
    });
  }
}
