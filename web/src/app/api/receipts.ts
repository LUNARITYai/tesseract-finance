import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Service } from '@angular/core';

import { ReceiptPage, ReceiptQuery } from './models';

/** Every Receipt request the UI makes. Components never use `HttpClient` directly. */
@Service()
export class ReceiptsService {
  private readonly url = '/api/v1/receipts';
  private readonly http = inject(HttpClient);

  /**
   * One page of Receipts, newest first, fetched again whenever `query` changes. Call it from an
   * injection context, such as a component field initializer: the request is cancelled when the
   * component is destroyed.
   */
  list(query: () => ReceiptQuery) {
    return httpResource<ReceiptPage>(() => ({ url: this.url, params: { ...query() } }));
  }

  /** Deletes the Receipt. Its Expense, if it was confirmed, stays. Sent on subscribe. */
  delete(id: string) {
    return this.http.delete<void>(`${this.url}/${id}`);
  }
}
