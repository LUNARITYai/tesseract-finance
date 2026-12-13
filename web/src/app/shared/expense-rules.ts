import { maxLength, pattern, SchemaPath } from '@angular/forms/signals';

/** What the API accepts: above 0, up to ten digits before the point and two after it. */
const AMOUNT = /^\s*(?=[\d.]*[1-9])\d{1,10}(\.\d{1,2})?\s*$/;

/** What the API assumes when no currency is sent. */
export const DEFAULT_CURRENCY = 'PLN';

/** What the API accepts in an Expense's fields. Blank passes: add `required` where it must not. */
export function amountRule(path: SchemaPath<string>): void {
  pattern(path, AMOUNT, {
    message: 'Amount is a number above 0 with at most two decimals, such as 12.50',
  });
}

export function currencyRule(path: SchemaPath<string>): void {
  pattern(path, /^\s*([A-Za-z]{3})?\s*$/, { message: 'Currency is three letters' });
}

/** A currency as typed, spelled the way the API stores it. */
export function normalizeCurrency(currency: string): string {
  return currency.trim().toUpperCase();
}

export function descriptionRule(path: SchemaPath<string>): void {
  maxLength(path, 500, { message: 'Description is at most 500 characters' });
}
