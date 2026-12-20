import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';

import { EditExpenseScreen } from './screens/EditExpenseScreen.js';
import { ExpenseListScreen } from './screens/ExpenseListScreen.js';
import { NewExpenseScreen } from './screens/NewExpenseScreen.js';
import './App.css';

export function App({ initialRoute = '/' }: { initialRoute?: string }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/" element={<ExpenseListScreen />} />
          <Route path="/expenses/new" element={<NewExpenseScreen />} />
          <Route path="/expenses/:id" element={<EditExpenseScreen />} />
          <Route path="*" element={<ExpenseListScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
