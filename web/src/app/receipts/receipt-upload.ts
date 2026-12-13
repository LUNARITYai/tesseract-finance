import { Component, DestroyRef, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';

import { ReceiptsService } from '../api/receipts';
import { ApiError } from '../shared/api-error';

/** Picks a photo and uploads it as a new Receipt, then opens that Receipt. */
@Component({
  selector: 'app-receipt-upload',
  imports: [ApiError],
  template: `
    <form (submit)="upload($event)">
      <label>
        Receipt photo
        <input type="file" accept="image/png,image/jpeg,image/webp" (change)="pick($event)" />
      </label>
      @if (previewUrl(); as url) {
        <img [src]="url" alt="Preview of the chosen photo" />
      }
      <app-api-error [error]="error()" />
      <button type="submit" [disabled]="!file() || uploading()" [attr.aria-busy]="uploading()">
        Upload
      </button>
    </form>
  `,
})
export class ReceiptUpload {
  private readonly receipts = inject(ReceiptsService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly file = signal<File | null>(null);

  protected readonly uploading = signal(false);
  protected readonly error = signal<unknown>(undefined);
  protected readonly previewUrl = signal<string | null>(null);

  constructor() {
    // An object URL keeps the file in memory until it is revoked.
    effect((onCleanup) => {
      const file = this.file();
      if (!file) return;
      const url = URL.createObjectURL(file);
      this.previewUrl.set(url);
      onCleanup(() => {
        URL.revokeObjectURL(url);
        this.previewUrl.set(null);
      });
    });
  }

  protected pick(event: Event): void {
    this.file.set((event.target as HTMLInputElement).files?.[0] ?? null);
    this.error.set(undefined);
  }

  protected upload(event: Event): void {
    event.preventDefault();
    const file = this.file();
    if (!file || this.uploading()) return;
    this.uploading.set(true);
    this.error.set(undefined);
    this.receipts
      .upload(file)
      // Leaving the page aborts the upload, so its answer cannot pull the user back.
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ id }) => this.router.navigate(['/receipts', id]),
        error: (error: unknown) => {
          this.error.set(error);
          this.uploading.set(false);
        },
      });
  }
}
