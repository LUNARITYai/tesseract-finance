import { DialogBackdrop, DialogContent, DialogRoot, DialogView } from '@lynx-js/lynx-ui';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';

import { NotFoundError, UnreachableError } from '../api/client.js';
import { deleteExpense, getExpense, updateExpense } from '../api/expenses.js';
import { queryKeys } from '../api/queryKeys.js';
import { ExpenseForm } from './ExpenseForm.js';
import { Header } from './Header.js';
import { StatusPanel } from './StatusPanel.js';
import { useGoHome } from './useGoHome.js';
import { draftOf, explainFailure } from './expenseFormRules.js';
import type { ExpenseFormValues } from './expenseFormRules.js';

export function EditExpenseScreen() {
  const { id = '' } = useParams();
  const { goHome, refreshAndGoHome } = useGoHome();
  // `gcTime: 0`: the form starts from what the API says now, never from a cached copy.
  const expense = useQuery({ queryKey: queryKeys.expense(id), queryFn: () => getExpense(id), gcTime: 0 });

  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | undefined>();

  const confirmDelete = async () => {
    'background only';
    if (deleting) return;
    setDeleting(true);
    setDeleteError(undefined);
    try {
      await deleteExpense(id);
    } catch (error) {
      // Already gone is what the user wanted.
      if (!(error instanceof NotFoundError)) {
        setDeleting(false);
        setConfirming(false);
        setDeleteError(explainFailure(error).form);
        return;
      }
    }
    await refreshAndGoHome();
  };

  const submit = async (values: ExpenseFormValues) => {
    'background only';
    await updateExpense(id, values);
    await refreshAndGoHome();
  };

  const retry = () => {
    'background only';
    void expense.refetch();
  };

  const askDelete = () => {
    'background only';
    setConfirming(true);
  };

  const keep = () => {
    'background only';
    setConfirming(false);
  };

  if (expense.isError) {
    if (expense.error instanceof NotFoundError) {
      return <StatusPanel message="This Expense no longer exists" actions={[{ label: 'Back to the list', onTap: goHome }]} />;
    }
    return (
      <StatusPanel
        message={expense.error instanceof UnreachableError ? 'Cannot reach the API' : 'Could not load this Expense'}
        actions={[
          { label: 'Try again', onTap: retry },
          { label: 'Back to the list', onTap: goHome },
        ]}
      />
    );
  }

  if (!expense.data) return <StatusPanel />;

  return (
    <view className="flex flex-col w-full h-full bg-white">
      <Header title="Edit Expense" backLabel="Cancel" onBack={goHome} />
      {deleteError && (
        <view className="p-3 mx-4 mt-4 bg-red-100 rounded">
          <text className="text-red-800" data-testid="delete-error">{deleteError}</text>
        </view>
      )}
      <ExpenseForm initial={draftOf(expense.data)} submitLabel="Save" onSubmit={submit} />
      <view className="px-4 pb-6">
        <view className="px-4 py-2 border border-red-600 rounded items-center" bindtap={askDelete}>
          <text className="text-red-600">Delete</text>
        </view>
      </view>
      <DialogRoot show={confirming} onShowChange={setConfirming}>
        <DialogView className="absolute w-full h-full flex flex-col items-center justify-center px-6">
          <DialogBackdrop className="absolute w-full h-full" style={{ backgroundColor: 'rgba(0, 0, 0, 0.5)' }} />
          <DialogContent className="w-full">
            <view className="flex flex-col w-full p-6 bg-white rounded-lg">
              <text className="text-lg font-semibold text-gray-900">Delete this Expense?</text>
              <text className="mt-2 text-gray-600">This cannot be undone.</text>
              <view className="flex flex-row justify-end mt-6">
                <view className="px-4 py-2" bindtap={keep}>
                  <text className="text-gray-700">Keep</text>
                </view>
                <view className="px-4 py-2 ml-2 bg-red-600 rounded" bindtap={confirmDelete}>
                  <text className="text-white">Confirm delete</text>
                </view>
              </view>
            </view>
          </DialogContent>
        </DialogView>
      </DialogRoot>
    </view>
  );
}
