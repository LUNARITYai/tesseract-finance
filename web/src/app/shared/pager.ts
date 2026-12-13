import { Component, computed, input, model } from '@angular/core';

import { neighbourOffsets } from './paging';

/** Previous and next buttons for a `limit`/`offset` list, with the range and total shown. */
@Component({
  selector: 'app-pager',
  template: `
    <nav aria-label="Pages">
      <button type="button" [disabled]="to().previous === null" (click)="go(to().previous)">
        Previous
      </button>
      <span>{{ offset() + 1 }}–{{ last() }} of {{ total() }}</span>
      <button type="button" [disabled]="to().next === null" (click)="go(to().next)">Next</button>
    </nav>
  `,
})
export class Pager {
  readonly total = input.required<number>();
  readonly limit = input.required<number>();
  /** Two-way: `[(offset)]`. */
  readonly offset = model.required<number>();

  protected readonly to = computed(() =>
    neighbourOffsets(this.offset(), this.limit(), this.total()),
  );
  protected readonly last = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  protected go(offset: number | null): void {
    if (offset !== null) this.offset.set(offset);
  }
}
