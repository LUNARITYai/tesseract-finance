import { apiRequest } from './client.js';
import type { components } from './schema.js';

export type Expense = components['schemas']['ExpenseRead'];
export type Category = components['schemas']['CategoryRead'];
export type ExpensePage = components['schemas']['Page_ExpenseRead'];

export const PAGE_SIZE = 20;

export const listExpenses = (offset: number) =>
  apiRequest<ExpensePage>('/api/v1/expenses', { query: { limit: PAGE_SIZE, offset } });

export const listCategories = () => apiRequest<Category[]>('/api/v1/categories');

export type Tag = components['schemas']['TagRead'];
export type ExpenseCreate = components['schemas']['ExpenseCreate'];

export const listTags = () => apiRequest<Tag[]>('/api/v1/tags');

export const createExpense = (body: ExpenseCreate) =>
  apiRequest<Expense>('/api/v1/expenses', { method: 'POST', body });

export type ExpensePatch = components['schemas']['ExpensePatch'];

export const getExpense = (id: string) => apiRequest<Expense>(`/api/v1/expenses/${encodeURIComponent(id)}`);

export const updateExpense = (id: string, body: ExpensePatch) =>
  apiRequest<Expense>(`/api/v1/expenses/${encodeURIComponent(id)}`, { method: 'PATCH', body });

export const deleteExpense = (id: string) =>
  apiRequest<void>(`/api/v1/expenses/${encodeURIComponent(id)}`, { method: 'DELETE' });
