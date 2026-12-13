/** Short names for the generated API types. `schema.d.ts` is written by `npm run api:types`. */
import { components } from './schema';

type Schemas = components['schemas'];

export type Receipt = Schemas['ReceiptRead'];
export type ReceiptAccepted = Schemas['ReceiptAccepted'];
export type OcrMetadata = Schemas['OcrMetadata'];
export type ReceiptPage = Schemas['Page_ReceiptRead_'];
export type ReceiptStatus = Schemas['ReceiptStatus'];
/** One entry of the `detail` list in a 422 request validation error. */
export type ValidationError = Schemas['ValidationError'];

/** Query of the Receipt list. Leave a filter out to mean "any": the API rejects empty values. */
export interface ReceiptQuery {
  limit: number;
  offset: number;
  status?: ReceiptStatus;
  confirmed?: boolean;
}
