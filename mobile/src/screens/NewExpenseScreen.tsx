import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { createExpense } from '../api/expenses.js';
import { ExpenseForm } from './ExpenseForm.js';
import type { ExpenseFormValues } from './expenseFormRules.js';

export function NewExpenseScreen() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const submit = async (values: ExpenseFormValues) => {
    'background only';
    await createExpense(values);
    // By key prefix, so every shape of the list's query is covered.
    await queryClient.invalidateQueries({ queryKey: ['expenses'] });
    navigate('/', { replace: true });
  };

  return (
    <view className="flex flex-col w-full h-full bg-white">
      <view className="flex flex-row items-center justify-between px-4 py-3 border-b border-gray-200">
        <text className="text-xl font-semibold text-gray-900">New Expense</text>
        <view className="px-3 py-1" bindtap={() => navigate('/', { replace: true })}>
          <text className="text-blue-600">Cancel</text>
        </view>
      </view>
      <ExpenseForm submitLabel="Save" onSubmit={submit} />
    </view>
  );
}
