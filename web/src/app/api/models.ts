/** Short names for the generated API types. `schema.d.ts` is written by `npm run api:types`. */
import { components } from './schema';

type Schemas = components['schemas'];

export type Receipt = Schemas['ReceiptRead'];
export type ReceiptAccepted = Schemas['ReceiptAccepted'];
export type OcrMetadata = Schemas['OcrMetadata'];
export type ReceiptPage = Schemas['Page_ReceiptRead_'];
/** One entry of the `detail` list in a 422 request validation error. */
export type ValidationError = Schemas['ValidationError'];
