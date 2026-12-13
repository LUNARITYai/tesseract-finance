import { Routes } from '@angular/router';

import { ExpenseEdit } from './expenses/expense-edit';
import { ExpenseList } from './expenses/expense-list';
import { ReceiptDetail } from './receipts/receipt-detail';
import { ReceiptList } from './receipts/receipt-list';

export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'receipts' },
  { path: 'receipts', component: ReceiptList, title: 'Receipts' },
  { path: 'receipts/:id', component: ReceiptDetail, title: 'Receipt' },
  { path: 'expenses', component: ExpenseList, title: 'Expenses' },
  { path: 'expenses/:id', component: ExpenseEdit, title: 'Expense' },
];
