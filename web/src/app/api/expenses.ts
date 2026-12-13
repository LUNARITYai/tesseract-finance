import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Service, Signal } from '@angular/core';

import { Expense, ExpenseCreate, ExpensePage, ExpenseQuery, ExpenseUpdate } from './models';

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
    return httpResource<ExpensePage>(() => ({ url: this.url, params: { ...query() } }));
  }

  /** One Expense, fetched again when `id` changes. Call it from an injection context. */
  get(id: Signal<string>) {
    return httpResource<Expense>(() => `${this.url}/${id()}`);
  }

  /** Records an Expense without a Receipt. Sent on subscribe. */
  create(body: ExpenseCreate) {
    return this.http.post<Expense>(this.url, body);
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
