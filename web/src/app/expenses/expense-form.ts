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
import { form, FormField, FormRoot, required } from '@angular/forms/signals';

import { ExpensesService } from '../api/expenses';
import { injectLookup } from '../api/lookup';
import { Expense, ExpenseUpdate } from '../api/models';
import { ApiError } from '../shared/api-error';
import { CategorySelect } from '../shared/category-select';
import {
  amountRule,
  currencyRule,
  descriptionRule,
  normalizeCurrency,
} from '../shared/expense-rules';
import { ExpenseFields } from '../shared/expense-fields';
import { sendFromForm } from '../shared/send-from-form';
import { TagSelect } from '../shared/tag-select';

/** What the fields hold before the user touches them. `''` stands for no value. */
function fieldsOf(expense: Expense) {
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

type Fields = ReturnType<typeof fieldsOf>;

/** The fields as the API would store them. */
function valuesOf(fields: Fields) {
  return {
    amount: fields.amount.trim(),
    currency: normalizeCurrency(fields.currency),
    date: fields.date,
    description: fields.description.trim() || null,
    source_url: fields.sourceUrl.trim() || null,
    is_planned: fields.isPlanned,
    category_id: fields.categoryId || null,
    // Their order means nothing.
    tag_ids: [...fields.tagIds].sort(),
  } satisfies ExpenseUpdate;
}

/** The PATCH body: only what differs from the Expense. */
function changesOf(fields: Fields, expense: Expense): ExpenseUpdate {
  const before: Record<string, unknown> = valuesOf(fieldsOf(expense));
  return Object.fromEntries(
    Object.entries(valuesOf(fields)).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(before[name]),
    ),
  );
}

/** Corrects an Expense. */
@Component({
  selector: 'app-expense-form',
  imports: [ApiError, CategorySelect, ExpenseFields, FormField, FormRoot, TagSelect],
  templateUrl: './expense-form.html',
})
export class ExpenseForm {
  readonly expense = input.required<Expense>();

  /** The Expense as the API saved it. Pass it back as `expense`. */
  readonly saved = output<Expense>();

  private readonly expenses = inject(ExpensesService);
  private readonly destroyRef = inject(DestroyRef);
  protected readonly lookup = injectLookup();

  private readonly model = linkedSignal(() => fieldsOf(this.expense()));
  protected readonly expenseForm = form(
    this.model,
    (path) => {
      required(path.amount, { message: 'Amount is required' });
      required(path.currency, { message: 'Currency is required' });
      required(path.date, { message: 'Date is required' });
      amountRule(path.amount);
      currencyRule(path.currency);
      descriptionRule(path.description);
    },
    { submission: { action: () => this.save() } },
  );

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
