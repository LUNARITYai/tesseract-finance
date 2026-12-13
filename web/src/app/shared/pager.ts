import { Component, computed, input, model } from '@angular/core';

/** Previous and next buttons for a `limit`/`offset` list, with the range and total shown. */
@Component({
  selector: 'app-pager',
  template: `
    <nav aria-label="Pages">
      <button type="button" [disabled]="offset() === 0" (click)="previous()">Previous</button>
      <span>{{ offset() + 1 }}–{{ last() }} of {{ total() }}</span>
      <button type="button" [disabled]="last() >= total()" (click)="next()">Next</button>
    </nav>
  `,
})
export class Pager {
  readonly total = input.required<number>();
  readonly limit = input.required<number>();
  /** Two-way: `[(offset)]`. */
  readonly offset = model.required<number>();

  protected readonly last = computed(() => Math.min(this.offset() + this.limit(), this.total()));

  protected previous(): void {
    this.offset.update((offset) => Math.max(0, offset - this.limit()));
  }

  protected next(): void {
    this.offset.update((offset) => offset + this.limit());
  }
}
