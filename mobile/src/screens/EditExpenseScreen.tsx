import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';

import { NotFoundError } from '../api/client.js';
import { getExpense, updateExpense } from '../api/expenses.js';
import type { Expense } from '../api/expenses.js';
import { ExpenseForm } from './ExpenseForm.js';
import type { ExpenseFormDraft, ExpenseFormValues } from './expenseFormRules.js';

function draftOf(expense: Expense): ExpenseFormDraft {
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

function Header({ title, onBack, backLabel }: { title: string; onBack: () => void; backLabel: string }) {
  return (
    <view className="flex flex-row items-center justify-between px-4 py-3 border-b border-gray-200">
      <text className="text-xl font-semibold text-gray-900">{title}</text>
      <view className="px-3 py-1" bindtap={onBack}>
        <text className="text-blue-600">{backLabel}</text>
      </view>
    </view>
  );
}

export function EditExpenseScreen() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // `gcTime: 0`: the form starts from what the API says now, never from a cached copy.
  const expense = useQuery({ queryKey: ['expenses', id], queryFn: () => getExpense(id), gcTime: 0 });

  const back = () => {
    'background only';
    void navigate('/', { replace: true });
  };

  const submit = async (values: ExpenseFormValues) => {
    'background only';
    await updateExpense(id, values);
    // By key prefix: the list in all its shapes and this Expense.
    await queryClient.invalidateQueries({ queryKey: ['expenses'] });
    void navigate('/', { replace: true });
  };

  if (expense.isError) {
    const missing = expense.error instanceof NotFoundError;
    return (
      <view className="flex flex-col items-center justify-center w-full h-full p-6 bg-white">
        <text className="text-lg font-semibold text-gray-900">
          {missing ? 'This Expense no longer exists' : 'Could not load this Expense'}
        </text>
        <view className="px-4 py-2 mt-4 bg-blue-600 rounded" bindtap={back}>
          <text className="text-white">Back to the list</text>
        </view>
      </view>
    );
  }

  if (!expense.data) {
    return (
      <view className="flex items-center justify-center w-full h-full bg-white">
        <text className="text-gray-500">Loading…</text>
      </view>
    );
  }

  return (
    <view className="flex flex-col w-full h-full bg-white">
      <Header title="Edit Expense" backLabel="Cancel" onBack={back} />
      <ExpenseForm initial={draftOf(expense.data)} submitLabel="Save" onSubmit={submit} />
    </view>
  );
}
