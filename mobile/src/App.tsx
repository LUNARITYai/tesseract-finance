import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';

import { ExpenseListScreen } from './screens/ExpenseListScreen.js';
import './App.css';

export function App({ initialRoute = '/' }: { initialRoute?: string }) {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialRoute]}>
        <Routes>
          <Route path="/" element={<ExpenseListScreen />} />
          <Route
            path="/expenses/new"
            element={
              <view className="flex items-center justify-center w-full h-full bg-white">
                <text className="text-lg text-gray-900">New Expense</text>
              </view>
            }
          />
          <Route path="*" element={<ExpenseListScreen />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
}
