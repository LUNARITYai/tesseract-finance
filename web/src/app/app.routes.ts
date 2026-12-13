import { Routes } from '@angular/router';

import { ExpenseEdit } from './expenses/expense-edit';
import { ExpenseList } from './expenses/expense-list';
import { ExpenseNew } from './expenses/expense-new';
import { ReceiptDetail } from './receipts/receipt-detail';
import { ReceiptList } from './receipts/receipt-list';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'receipts' },
  { path: 'receipts', component: ReceiptList, title: 'Receipts' },
  { path: 'receipts/:id', component: ReceiptDetail, title: 'Receipt' },
  { path: 'expenses', component: ExpenseList, title: 'Expenses' },
  // Before `:id`, which would take `new` for an Expense.
  { path: 'expenses/new', component: ExpenseNew, title: 'New Expense' },
  { path: 'expenses/:id', component: ExpenseEdit, title: 'Expense' },
];
