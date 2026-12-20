import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { listCategories, listExpenses } from '../api/expenses.js';
import type { Expense } from '../api/expenses.js';

function ExpenseRow({ expense, categoryName }: { expense: Expense; categoryName: string | undefined }) {
  return (
    <view className="flex flex-col px-4 py-3 border-b border-gray-200">
      <view className="flex flex-row justify-between">
        <text className="text-lg font-semibold text-gray-900">{`${expense.amount} ${expense.currency}`}</text>
        <text className="text-gray-500">{expense.date}</text>
      </view>
      {expense.is_planned && (
        <view className="self-start px-2 mt-1 bg-amber-100 rounded">
          <text className="text-sm text-amber-800">Planned</text>
        </view>
      )}
      {categoryName !== undefined && <text className="mt-1 text-gray-700">{categoryName}</text>}
      {expense.description !== null && expense.description !== undefined && (
        <text className="mt-1 text-gray-900">{expense.description}</text>
      )}
      {expense.tags.length > 0 && (
        <view className="flex flex-row flex-wrap mt-1">
          {expense.tags.map((tag) => (
            <view key={tag.id} className="px-2 mr-1 bg-blue-100 rounded">
              <text className="text-sm text-blue-800">{tag.name}</text>
            </view>
          ))}
        </view>
      )}
    </view>
  );
}

export function ExpenseListScreen() {
  const navigate = useNavigate();
  const expenses = useQuery({ queryKey: ['expenses', 'list'], queryFn: () => listExpenses(0) });
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories });

  const retry = () => {
    'background only';
    void expenses.refetch();
    void categories.refetch();
  };

  if (expenses.isError) {
    return (
      <view className="flex flex-col items-center justify-center w-full h-full p-6 bg-white">
        <text className="text-lg font-semibold text-gray-900">
          {expenses.error.name === 'UnreachableError' ? 'Cannot reach the API' : 'Could not load your Expenses'}
        </text>
        <view className="px-4 py-2 mt-4 bg-blue-600 rounded" bindtap={retry}>
          <text className="text-white">Try again</text>
        </view>
      </view>
    );
  }

  if (!expenses.data) {
    return (
      <view className="flex items-center justify-center w-full h-full bg-white">
        <text className="text-gray-500">Loading…</text>
      </view>
    );
  }

  const names = new Map((categories.data ?? []).map((c) => [c.id, c.name]));

  const addExpense = () => navigate('/expenses/new');

  return (
    <view className="flex flex-col w-full h-full bg-white">
      <scroll-view className="w-full flex-1" scroll-orientation="vertical">
        {expenses.data.items.length === 0 && (
          <view className="flex flex-col items-center p-6">
            <text className="text-lg text-gray-700">No Expenses yet</text>
          </view>
        )}
        {expenses.data.items.map((expense) => (
          <ExpenseRow
            key={expense.id}
            expense={expense}
            categoryName={expense.category_id ? names.get(expense.category_id) : undefined}
          />
        ))}
      </scroll-view>
      <view className="items-center py-3 m-4 bg-blue-600 rounded" bindtap={addExpense}>
        <text className="font-semibold text-white">
          {expenses.data.items.length === 0 ? 'Add your first Expense' : 'Add Expense'}
        </text>
      </view>
    </view>
  );
}
