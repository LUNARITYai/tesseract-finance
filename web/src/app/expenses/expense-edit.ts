import { Component, computed, DestroyRef, inject, input, linkedSignal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ExpensesService } from '../api/expenses';
import { ApiError } from '../shared/api-error';
import { ConfirmDelete } from '../shared/confirm-delete';
import { ExpenseForm } from './expense-form';

@Component({
  selector: 'app-expense-edit',
  imports: [ApiError, ConfirmDelete, ExpenseForm, RouterLink],
  templateUrl: './expense-edit.html',
})
export class ExpenseEdit {
  /** From the `:id` route parameter. */
  readonly id = input.required<string>();

  private readonly expenses = inject(ExpensesService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly request = this.expenses.get(this.id);
  /** 422 means the id in the URL is not a UUID, so no Expense can have it. */
  protected readonly notFound = computed(() => [404, 422].includes(this.request.statusCode() ?? 0));

  // Both start over if the route moves on to another Expense.
  protected readonly deleting = linkedSignal({ source: this.id, computation: () => false });
  protected readonly deleteError = linkedSignal<string, unknown>({
    source: this.id,
    computation: () => undefined,
  });

  protected delete(): void {
    const id = this.id();
    this.deleting.set(true);
    this.deleteError.set(undefined);
    // Not cancelled on leaving: the user asked for the delete, so let it finish.
    this.expenses.delete(id).subscribe({
      next: () => {
        // Only if this Expense is still on screen: do not pull the user back from elsewhere.
        if (this.destroyRef.destroyed || this.id() !== id) return;
        void this.router.navigate(['/expenses'], { replaceUrl: true });
      },
      error: (error: unknown) => {
        if (this.destroyRef.destroyed || this.id() !== id) return;
        this.deleting.set(false);
        this.deleteError.set(error);
      },
    });
  }
}
