import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Service, Signal } from '@angular/core';

import { Expense, ExpensePage, ExpenseQuery, ExpenseUpdate } from './models';

/** Every Expense request the UI makes. */
@Service()
export class ExpensesService {
  private readonly http = inject(HttpClient);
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

  /** One Expense, fetched again when `id` changes. Call it from an injection context. */
  get(id: Signal<string>) {
    return httpResource<Expense>(() => `${this.url}/${id()}`);
  }

  /** Changes only the fields the body has. Sent on subscribe. */
  update(id: string, body: ExpenseUpdate) {
    return this.http.patch<Expense>(`${this.url}/${id}`, body);
  }

  /** Deletes the Expense. Its Receipt, if it has one, stays. Sent on subscribe. */
  delete(id: string) {
    return this.http.delete<void>(`${this.url}/${id}`);
  }
}
