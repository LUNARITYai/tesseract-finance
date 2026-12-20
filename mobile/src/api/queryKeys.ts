/** Query keys in one place. `expenses` is the prefix of the list and of every single Expense. */
export const queryKeys = {
  expenses: ['expenses'] as const,
  expenseList: ['expenses', 'list'] as const,
  expense: (id: string) => ['expenses', id] as const,
  categories: ['categories'] as const,
  tags: ['tags'] as const,
};
