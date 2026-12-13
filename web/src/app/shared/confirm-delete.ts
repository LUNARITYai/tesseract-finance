import { Component, input, output, signal } from '@angular/core';

/** A Delete button that asks in place before it emits `confirmed`. */
@Component({
  selector: 'app-confirm-delete',
  template: `
    @if (asking()) {
      <span>{{ question() }}</span>
      <button type="button" (click)="confirm()">Yes, delete</button>
      <button type="button" (click)="asking.set(false)">Cancel</button>
    } @else {
      <button type="button" [disabled]="busy()" (click)="asking.set(true)">Delete</button>
    }
  `,
})
export class ConfirmDelete {
  readonly question = input.required<string>();
  /** While the delete is under way. */
  readonly busy = input(false);
  readonly confirmed = output<void>();

  protected readonly asking = signal(false);

  protected confirm(): void {
    this.asking.set(false);
    this.confirmed.emit();
  }
}
