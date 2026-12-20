import type { Expense } from '../api/expenses.js';
import { CodedError, HttpError, NotFoundError, UnreachableError, ValidationError } from '../api/client.js';

/** What the form holds while the user types. */
export interface ExpenseFormDraft {
  amount: string;
  currency: string;
  date: string;
  description: string;
  categoryId: string | null;
  tagIds: string[];
  isPlanned: boolean;
}

/** What the form sends: the fields of an Expense, in the API's shape. */
export interface ExpenseFormValues {
  amount: string;
  currency: string;
  date: string;
  description: string | null;
  category_id: string | null;
  tag_ids: string[];
  is_planned: boolean;
}

export type FieldName = 'amount' | 'currency' | 'date' | 'description' | 'category_id' | 'tag_ids' | 'is_planned';
export type FieldErrors = Partial<Record<FieldName, string>>;

const FIELDS: FieldName[] = ['amount', 'currency', 'date', 'description', 'category_id', 'tag_ids', 'is_planned'];

export const MAX_DESCRIPTION = 500;

const pad = (n: number) => String(n).padStart(2, '0');

/** The device's local calendar date, `daysAgo` days back. Never a UTC conversion. */
export function localDate(daysAgo = 0, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function emptyDraft(): ExpenseFormDraft {
  return { amount: '', currency: 'PLN', date: localDate(), description: '', categoryId: null, tagIds: [], isPlanned: false };
}

function amountError(raw: string): string | undefined {
  const amount = raw.trim().replace(',', '.');
  if (amount === '') return 'Enter an amount';
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(amount)) return 'The amount must be a number';
  if (Number(amount) <= 0) return 'The amount must be above 0';
  if ((amount.split('.')[1] ?? '').length > 2) return 'At most two decimals';
  return undefined;
}

function dateError(date: string): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return 'Use the form YYYY-MM-DD';
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  const real = check.getUTCFullYear() === year && check.getUTCMonth() === month - 1 && check.getUTCDate() === day;
  return real && year >= 1 ? undefined : 'This is not a real date';
}

/** The mistakes that are obvious before anything is sent. The API stays the authority. */
export function checkDraft(draft: ExpenseFormDraft): FieldErrors {
  const errors: FieldErrors = {};
  const amount = amountError(draft.amount);
  if (amount) errors.amount = amount;
  if (!/^[A-Za-z]{3}$/.test(draft.currency.trim())) errors.currency = 'The currency is three letters';
  const date = dateError(draft.date.trim());
  if (date) errors.date = date;
  if (draft.description.length > MAX_DESCRIPTION) errors.description = `At most ${MAX_DESCRIPTION} characters`;
  return errors;
}

export function draftToValues(draft: ExpenseFormDraft): ExpenseFormValues {
  const description = draft.description.trim();
  return {
    amount: draft.amount.trim().replace(',', '.'),
    currency: draft.currency.trim().toUpperCase(),
    date: draft.date.trim(),
    description: description === '' ? null : description,
    category_id: draft.categoryId,
    tag_ids: draft.tagIds,
    is_planned: draft.isPlanned,
  };
}

/** The form's draft for an existing Expense. */
export function draftOf(expense: Expense): ExpenseFormDraft {
  return {
    amount: expense.amount,
    currency: expense.currency,
    date: expense.date,
    description: expense.description ?? '',
    categoryId: expense.category_id ?? null,
    tagIds: expense.tags.map((t) => t.id),
    isPlanned: expense.is_planned,
  };
}

/** Splits a save failure into messages for fields and a message for the whole form. */
export function explainFailure(error: unknown): { fields: FieldErrors; form: string | undefined } {
  const fields: FieldErrors = {};
  if (error instanceof ValidationError) {
    const rest: string[] = [];
    for (const { loc, msg } of error.fields) {
      const last = [...loc].reverse().find((part) => typeof part === 'string');
      const name = FIELDS.find((f) => f === last);
      if (name) fields[name] = fields[name] ? `${fields[name]}. ${msg}` : msg;
      else rest.push(msg);
    }
    return { fields, form: rest.length > 0 ? rest.join('. ') : undefined };
  }
  if (error instanceof CodedError) return { fields, form: error.detail };
  if (error instanceof UnreachableError) return { fields, form: 'Cannot reach the API. Check the connection and try again.' };
  if (error instanceof NotFoundError) return { fields, form: 'This Expense no longer exists.' };
  if (error instanceof HttpError) return { fields, form: `The API answered ${error.status}. Try again.` };
  return { fields, form: 'Something went wrong. Try again.' };
}
