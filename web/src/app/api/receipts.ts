import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';

import { ReceiptPage } from './models';

/** Every Receipt request the UI makes. Components never use `HttpClient` directly. */
@Service()
export class ReceiptsService {
  private readonly url = '/api/v1/receipts';

  /**
   * The newest Receipts (first page). Call it from an injection context, such as a component
   * field initializer: the request is cancelled when the component is destroyed.
   */
  list() {
    return httpResource<ReceiptPage>(() => this.url);
  }
}
