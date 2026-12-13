import { Component, input } from '@angular/core';

/** Placeholder until the Expense edit form is built. */
@Component({
  selector: 'app-expense-edit',
  template: `
    <h1>Expense</h1>
    <p>Editing Expense {{ id() }} is not built yet.</p>
  `,
})
export class ExpenseEdit {
  /** From the `:id` route parameter. */
  readonly id = input.required<string>();
}
