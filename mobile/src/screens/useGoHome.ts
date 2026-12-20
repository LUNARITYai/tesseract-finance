import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';

import { queryKeys } from '../api/queryKeys.js';

/** `goHome()` leaves for the list; `refreshAndGoHome()` first refreshes every Expense query, so the list shows the change. */
export function useGoHome() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const goHome = () => {
    'background only';
    void navigate('/', { replace: true });
  };

  const refreshAndGoHome = async () => {
    'background only';
    await queryClient.invalidateQueries({ queryKey: queryKeys.expenses });
    void navigate('/', { replace: true });
  };

  return { goHome, refreshAndGoHome };
}
