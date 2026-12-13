import { HttpTestingController } from '@angular/common/http/testing';

/** Matches the Receipt list request, whatever its query. */
export const isReceiptList = (request: { method: string; url: string }) =>
  request.method === 'GET' && request.url === '/api/v1/receipts';

/** The one Receipt list request the page is waiting on. */
export function expectReceiptList(api: HttpTestingController) {
  return api.expectOne(isReceiptList);
}
