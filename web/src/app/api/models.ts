/** Short names for the generated API types. `schema.d.ts` is written by `npm run api:types`. */
import { components, operations } from './schema';

type Schemas = components['schemas'];

export type Receipt = Schemas['ReceiptRead'];
export type ReceiptAccepted = Schemas['ReceiptAccepted'];
export type OcrMetadata = Schemas['OcrMetadata'];
export type ReceiptPage = Schemas['Page_ReceiptRead_'];
/** One entry of the `detail` list in a 422 request validation error. */
export type ValidationError = Schemas['ValidationError'];
export type Category = Schemas['CategoryRead'];
export type Tag = Schemas['TagRead'];
export type Expense = Schemas['ExpenseRead'];
export type ExpensePage = Schemas['Page_ExpenseRead_'];
/** The query parameters of the Expense list. Leave unset filters out: `undefined` is sent as text. */
export type ExpenseQuery = NonNullable<
  operations['list_expenses_api_v1_expenses_get']['parameters']['query']
>;
