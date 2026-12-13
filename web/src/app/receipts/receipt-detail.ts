import { Component, input } from '@angular/core';

/** Placeholder until the Receipt page is built. */
@Component({
  selector: 'app-receipt-detail',
  template: `
    <h1>Receipt</h1>
    <p>Details of Receipt {{ id() }} are not built yet.</p>
  `,
})
export class ReceiptDetail {
  /** From the `:id` route parameter. */
  readonly id = input.required<string>();
}
