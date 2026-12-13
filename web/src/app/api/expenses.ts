import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';

import { ExpensePage, ExpenseQuery } from './models';

/** Every Expense request the UI makes. */
@Service()
export class ExpensesService {
  private readonly url = '/api/v1/expenses';

  /**
   * A page of Expenses, newest date first. It is requested again whenever `query` changes.
   * Call from an injection context.
   */
  list(query: () => ExpenseQuery) {
    return httpResource<ExpensePage>(() => ({
      url: this.url,
      // Drop unset filters: `undefined` would be sent as text and rejected.
      params: Object.fromEntries(
        Object.entries(query()).filter(([, value]) => value !== undefined && value !== null),
      ) as Record<string, string | number | boolean>,
    }));
  }
}
