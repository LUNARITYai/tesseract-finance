import { Component, computed, inject, input, linkedSignal } from '@angular/core';
import { form, FormField, FormRoot } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';

import { ExpensesService } from '../api/expenses';
import { injectLookup } from '../api/lookup';
import { Expense, ExpenseQuery } from '../api/models';
import { ApiError } from '../shared/api-error';
import { currencyRule, normalizeCurrency } from '../shared/expense-rules';
import { leavePagesPastTheEnd, neighbourOffsets, PAGE_SIZE } from '../shared/paging';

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
  protected readonly expenses = inject(ExpensesService).list(() => this.query());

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
      currencyRule(path.currency);
    },
    { submission: { action: () => this.applyFilters() } },
  );

  constructor() {
    // In place of the empty page, so that Back does not lead to it again.
    leavePagesPastTheEnd(this.expenses, (offset) => {
      void this.router.navigate(['/expenses'], {
        queryParams: { offset: offset || null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });
  }

  private query(): ExpenseQuery {
    const start_date = this.start_date();
    const end_date = this.end_date();
    const category_id = this.category_id();
    const tag_id = this.tag_id();
    const currency = this.currency();
    const is_planned = PLANNED[this.is_planned() ?? ''];
    return {
      limit: PAGE_SIZE,
      offset: this.pageOffset(),
      ...(start_date && { start_date }),
      ...(end_date && { end_date }),
      ...(category_id && { category_id }),
      ...(tag_id && { tag_id }),
      ...(currency && { currency }),
      ...(is_planned !== undefined && { is_planned }),
    };
  }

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
    const currency = normalizeCurrency(filters.currency);
    // Replaces the whole query, so `offset` goes too and the list starts at its first page.
    const queryParams = Object.fromEntries(
      Object.entries({ ...filters, currency }).filter(([, value]) => value !== ''),
    );
    await this.router.navigate(['/expenses'], { queryParams });
  }

  /** The range on screen and where Previous and Next lead; `null` while there is no page. */
  protected readonly pages = computed(() => {
    if (!this.expenses.hasValue()) {
      return null;
    }
    const { items, total } = this.expenses.value();
    const offset = this.pageOffset();
    return {
      total,
      first: offset + 1,
      last: offset + items.length,
      ...neighbourOffsets(offset, PAGE_SIZE, total),
    };
  });

  protected tagNames(expense: Expense): string {
    return expense.tags.map((tag) => tag.name).join(', ');
  }
}
