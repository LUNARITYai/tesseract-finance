import { Component, input } from '@angular/core';
import { FieldTree, FormField } from '@angular/forms/signals';

import { FieldErrors } from './field-errors';

/**
 * The inputs every Expense form has, each with its messages. Their rules are in `expense-rules`:
 * `<app-expense-fields [amount]="form.amount" [currency]="form.currency" ... />`.
 */
@Component({
  selector: 'app-expense-fields',
  imports: [FieldErrors, FormField],
  template: `
    <label>
      Amount
      <input type="text" inputmode="decimal" [formField]="amount()" />
      <app-field-errors [field]="amount()" />
    </label>
    <label>
      Currency
      <input type="text" [formField]="currency()" />
      <app-field-errors [field]="currency()" />
    </label>
    <label>
      Date
      <input type="date" [formField]="date()" />
      <app-field-errors [field]="date()" />
    </label>
    <label>
      Description
      <input type="text" [formField]="description()" />
      <app-field-errors [field]="description()" />
    </label>
  `,
})
export class ExpenseFields {
  readonly amount = input.required<FieldTree<string>>();
  readonly currency = input.required<FieldTree<string>>();
  readonly date = input.required<FieldTree<string>>();
  readonly description = input.required<FieldTree<string>>();
}
