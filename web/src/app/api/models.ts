/** Short names for the generated API types. `schema.d.ts` is written by `npm run api:types`. */
import { components, operations } from './schema';

type Schemas = components['schemas'];

export type Receipt = Schemas['ReceiptRead'];
export type ReceiptAccepted = Schemas['ReceiptAccepted'];
export type ReceiptConfirm = Schemas['ReceiptConfirm'];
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

export type Category = Schemas['CategoryRead'];
export type Tag = Schemas['TagRead'];
export type Expense = Schemas['ExpenseRead'];
export type ExpenseCreate = Schemas['ExpenseCreate'];
export type ExpenseUpdate = Schemas['ExpenseUpdate'];
export type ExpensePage = Schemas['Page_ExpenseRead_'];
type ExpenseParams = NonNullable<
  operations['list_expenses_api_v1_expenses_get']['parameters']['query']
>;
/** Query of the Expense list. Leave a filter out to mean "any": `null` would be sent as text. */
export type ExpenseQuery = { [Name in keyof ExpenseParams]: NonNullable<ExpenseParams[Name]> };
