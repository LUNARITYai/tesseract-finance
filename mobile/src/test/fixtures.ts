import type { components } from '../api/schema.js';

export type Expense = components['schemas']['ExpenseRead'];
export type Category = components['schemas']['CategoryRead'];
export type Tag = components['schemas']['TagRead'];
export type ExpensePage = components['schemas']['Page_ExpenseRead'];

export function category(overrides: Partial<Category> = {}): Category {
  return { id: '00000000-0000-4000-8000-0000000000c1', name: 'Groceries', is_global: true, ...overrides };
}

export function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: '00000000-0000-4000-8000-0000000000e1',
    amount: '25.00',
    currency: 'PLN',
    date: '2026-12-01',
    description: null,
    category_id: null,
    is_planned: false,
    tags: [],
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
    ...overrides,
  };
}

export function expensePage(items: Expense[], overrides: Partial<ExpensePage> = {}): ExpensePage {
  return { items, total: items.length, limit: 20, offset: 0, ...overrides };
}
