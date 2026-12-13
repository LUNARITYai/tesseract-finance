import { Component, computed, inject, input, signal } from '@angular/core';

import { ReceiptsService } from '../api/receipts';

/** A Receipt's stored photo, scaled to fit, which opens at full size. */
@Component({
  selector: 'app-receipt-photo',
  template: `
    @if (failed()) {
      <p>The photo is not available.</p>
    } @else {
      <a [href]="url()" target="_blank">
        <img [src]="url()" alt="Receipt photo" (error)="failed.set(true)" />
      </a>
    }
  `,
})
export class ReceiptPhoto {
  readonly id = input.required<string>();

  private readonly receipts = inject(ReceiptsService);
  protected readonly url = computed(() => this.receipts.imageUrl(this.id()));
  protected readonly failed = signal(false);
}
