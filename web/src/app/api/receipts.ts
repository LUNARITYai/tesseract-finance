import { HttpClient, httpResource } from '@angular/common/http';
import { inject, Service, Signal } from '@angular/core';

import { Receipt, ReceiptAccepted, ReceiptPage } from './models';

/** Every Receipt request the UI makes. Components never use `HttpClient` directly. */
@Service()
export class ReceiptsService {
  private readonly http = inject(HttpClient);
  private readonly url = '/api/v1/receipts';

  /**
   * The newest Receipts (first page). Call it from an injection context, such as a component
   * field initializer: the request is cancelled when the component is destroyed.
   */
  list() {
    return httpResource<ReceiptPage>(() => this.url);
  }

  /** One Receipt, fetched again when `id` changes. Call it from an injection context. */
  get(id: Signal<string>) {
    return httpResource<Receipt>(() => `${this.url}/${id()}`);
  }

  /** Uploads a photo. The answer comes back before the photo is read. */
  upload(file: File) {
    const body = new FormData();
    body.set('file', file);
    return this.http.post<ReceiptAccepted>(this.url, body);
  }
}
