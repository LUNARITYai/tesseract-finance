import { createExpense } from '../api/expenses.js';
import { ExpenseForm } from './ExpenseForm.js';
import { Header } from './Header.js';
import { useGoHome } from './useGoHome.js';
import type { ExpenseFormValues } from './expenseFormRules.js';

export function NewExpenseScreen() {
  const { goHome, refreshAndGoHome } = useGoHome();

  const submit = async (values: ExpenseFormValues) => {
    'background only';
    await createExpense(values);
    await refreshAndGoHome();
  };

  return (
    <view className="flex flex-col w-full h-full bg-white">
      <Header title="New Expense" backLabel="Cancel" onBack={goHome} />
      <ExpenseForm submitLabel="Save" onSubmit={submit} />
    </view>
  );
}
