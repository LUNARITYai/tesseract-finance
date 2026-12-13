import { Component, input } from '@angular/core';
import { FieldTree, FormField, required, schema, validate } from '@angular/forms/signals';

import { Category, ExpenseUpdate, Tag } from '../api/models';
import { CategorySelect } from '../shared/category-select';
import { ExpenseFields } from '../shared/expense-fields';
import {
  amountRule,
  currencyRule,
  descriptionRule,
  normalizeCurrency,
} from '../shared/expense-rules';
import { TagSelect } from '../shared/tag-select';

/** What the fields of a whole Expense hold. `''` stands for no value. */
export interface ExpenseDraft {
  amount: string;
  currency: string;
  date: string;
  description: string;
  sourceUrl: string;
  isPlanned: boolean;
  categoryId: string;
  tagIds: string[];
}

export const expenseSchema = schema<ExpenseDraft>((path) => {
  required(path.amount, { message: 'Amount is required' });
  required(path.currency, { message: 'Currency is required' });
  // `required` takes spaces for a value.
  validate(path.currency, ({ value }) =>
    value() && !value().trim() ? { kind: 'required', message: 'Currency is required' } : undefined,
  );
  required(path.date, { message: 'Date is required' });
  amountRule(path.amount);
  currencyRule(path.currency);
  descriptionRule(path.description);
});

/** The fields as the API would store them. */
export function apiValuesOf(draft: ExpenseDraft) {
  return {
    amount: draft.amount.trim(),
    currency: normalizeCurrency(draft.currency),
    date: draft.date,
    description: draft.description.trim() || null,
    source_url: draft.sourceUrl.trim() || null,
    is_planned: draft.isPlanned,
    category_id: draft.categoryId || null,
    // Their order means nothing.
    tag_ids: [...draft.tagIds].sort(),
  } satisfies ExpenseUpdate;
}

/**
 * The inputs for every field of an Expense:
 * `<app-full-expense-fields [fields]="form" [categories]="..." [tags]="..." />`, where `form`
 * follows `expenseSchema`.
 */
@Component({
  selector: 'app-full-expense-fields',
  imports: [CategorySelect, ExpenseFields, FormField, TagSelect],
  template: `
    <app-expense-fields
      [amount]="fields().amount"
      [currency]="fields().currency"
      [date]="fields().date"
      [description]="fields().description"
    />
    <label>
      Source URL
      <input type="text" [formField]="fields().sourceUrl" />
    </label>
    <label>
      <input type="checkbox" [formField]="fields().isPlanned" />
      Planned
    </label>
    <label>
      Category
      <app-category-select [formField]="fields().categoryId" [categories]="categories()" />
    </label>
    <label>
      Tags
      <app-tag-select [formField]="fields().tagIds" [tags]="tags()" />
    </label>
  `,
})
export class FullExpenseFields {
  readonly fields = input.required<FieldTree<ExpenseDraft>>();
  readonly categories = input.required<Category[]>();
  readonly tags = input.required<Tag[]>();
}
