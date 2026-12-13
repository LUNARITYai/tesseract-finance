import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { form, FormField, FormRoot, pattern } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';

import { ExpensesService } from '../api/expenses';
import { injectLookup } from '../api/lookup';
import { Expense } from '../api/models';
import { ApiError } from '../shared/api-error';

const PAGE_SIZE = 20;
/** `is_planned` as the URL spells it; anything else means any. */
const PLANNED: Record<string, boolean> = { true: true, false: false };

@Component({
  selector: 'app-expense-list',
  imports: [ApiError, FormField, FormRoot, RouterLink],
  templateUrl: './expense-list.html',
})
export class ExpenseList {
  // The URL query is the state of this page: the router binds each parameter to the input of
  // the same name, hence the API's snake_case. An absent parameter arrives as `undefined`.
  readonly start_date = input<string>();
  readonly end_date = input<string>();
  readonly category_id = input<string>();
  readonly tag_id = input<string>();
  readonly currency = input<string>();
  readonly is_planned = input<string>();
  readonly offset = input<string>();

  private readonly router = inject(Router);
  protected readonly lookup = injectLookup();
  private readonly pageOffset = computed(() => Math.max(0, Math.trunc(Number(this.offset())) || 0));
  protected readonly expenses = inject(ExpensesService).list(() => ({
    start_date: this.start_date() || undefined,
    end_date: this.end_date() || undefined,
    category_id: this.category_id() || undefined,
    tag_id: this.tag_id() || undefined,
    currency: this.currency() || undefined,
    is_planned: PLANNED[this.is_planned() ?? ''],
    limit: PAGE_SIZE,
    offset: this.pageOffset(),
  }));

  /** What the filter fields show: the URL's filters, until the user edits them. */
  private readonly filters = linkedSignal(() => ({
    start_date: this.start_date() ?? '',
    end_date: this.end_date() ?? '',
    category_id: this.category_id() ?? '',
    tag_id: this.tag_id() ?? '',
    currency: this.currency() ?? '',
    is_planned: this.is_planned() ?? '',
  }));
  protected readonly filterForm = form(
    this.filters,
    (path) => {
      pattern(path.currency, /^\s*([A-Za-z]{3})?\s*$/, { message: 'Currency is three letters' });
    },
    { submission: { action: () => this.applyFilters() } },
  );

  protected clearFilters(): void {
    this.filters.set({
      start_date: '',
      end_date: '',
      category_id: '',
      tag_id: '',
      currency: '',
      is_planned: '',
    });
    void this.router.navigate(['/expenses']);
  }

  /** Writing the URL is all it takes: the new query comes back through the inputs. */
  private async applyFilters(): Promise<void> {
    const filters = this.filters();
    const currency = filters.currency.trim().toUpperCase();
    // Replaces the whole query, so `offset` goes too and the list starts at its first page.
    const queryParams = Object.fromEntries(
      Object.entries({ ...filters, currency }).filter(([, value]) => value !== ''),
    );
    await this.router.navigate(['/expenses'], { queryParams });
  }

  /** Where Previous and Next lead for the page on screen; `null` where there is none. */
  protected readonly pages = computed(() => {
    if (!this.expenses.hasValue()) {
      return null;
    }
    const { items, total } = this.expenses.value();
    const offset = this.pageOffset();
    // From past the end, Previous leads to the last page that has Expenses.
    const lastOffset = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1) * PAGE_SIZE;
    return {
      total,
      first: offset + 1,
      last: offset + items.length,
      previous: offset > 0 ? Math.min(Math.max(0, offset - PAGE_SIZE), lastOffset) : null,
      next: offset + PAGE_SIZE < total ? offset + PAGE_SIZE : null,
    };
  });

  protected tagNames(expense: Expense): string {
    return expense.tags.map((tag) => tag.name).join(', ');
  }
}
