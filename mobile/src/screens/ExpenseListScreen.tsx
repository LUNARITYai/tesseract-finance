import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { PAGE_SIZE, listCategories, listExpenses } from '../api/expenses.js';
import type { Expense } from '../api/expenses.js';

function ExpenseRow({
  expense,
  categoryName,
  onOpen,
}: {
  expense: Expense;
  categoryName: string | undefined;
  onOpen: () => void;
}) {
  return (
    <view className="flex flex-col px-4 py-3 border-b border-gray-200" bindtap={onOpen}>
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
  const [pulling, setPulling] = useState(false);
  const expenses = useInfiniteQuery({
    queryKey: ['expenses', 'list'],
    queryFn: ({ pageParam }) => listExpenses(pageParam),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.length * PAGE_SIZE;
      return loaded < last.total ? loaded : undefined;
    },
  });
  const categories = useQuery({ queryKey: ['categories'], queryFn: listCategories });

  const retry = () => {
    'background only';
    void expenses.refetch();
    void categories.refetch();
  };

  const loadMore = () => {
    'background only';
    if (expenses.hasNextPage && !expenses.isFetchingNextPage) void expenses.fetchNextPage();
  };

  const onRefreshState = (event: { detail: { state: number } }) => {
    'background only';
    setPulling(event.detail.state !== 0);
  };

  const refresh = async () => {
    'background only';
    try {
      await expenses.refetch();
    } finally {
      lynx.createSelectorQuery().select('#expense-refresh').invoke({ method: 'finishRefresh' }).exec();
    }
  };

  const addExpense = () => {
    'background only';
    void navigate('/expenses/new');
  };

  const openExpense = (id: string) => {
    'background only';
    void navigate(`/expenses/${id}`);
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

  const items = expenses.data.pages.flatMap((page) => page.items);

  if (items.length === 0) {
    return (
      <view className="flex flex-col items-center justify-center w-full h-full p-6 bg-white">
        <text className="text-lg font-semibold text-gray-900">No Expenses yet</text>
        <view className="px-4 py-2 mt-4 bg-blue-600 rounded" bindtap={addExpense}>
          <text className="text-white">Add your first Expense</text>
        </view>
      </view>
    );
  }

  return (
    <view className="flex flex-col w-full h-full bg-white">
    <refresh id="expense-refresh" className="w-full flex-1" enable-refresh={true} bindstartrefresh={refresh}
      bindrefreshstatechange={onRefreshState}
    >
      <refresh-header className="flex items-center justify-center w-full h-16">
        {pulling && <text className="text-gray-500">Refreshing…</text>}
      </refresh-header>
      <scroll-view
        className="w-full h-full bg-white"
        scroll-orientation="vertical"
        lower-threshold={200}
        bindscrolltolower={loadMore}
      >
        {items.map((expense) => (
          <ExpenseRow
            key={expense.id}
            expense={expense}
            onOpen={() => openExpense(expense.id)}
            categoryName={expense.category_id ? names.get(expense.category_id) : undefined}
          />
        ))}
      </scroll-view>
    </refresh>
    <view className="items-center py-3 m-4 bg-blue-600 rounded" bindtap={addExpense}>
      <text className="font-semibold text-white">Add Expense</text>
    </view>
    </view>
  );
}
