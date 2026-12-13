import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, Observable } from 'rxjs';

import { errorMessage } from '../api/error-message';

/**
 * Sends a Signal Forms submission's request. A rejected one comes back as an error on the form,
 * gone at the next edit. Leaving the page aborts the request, so its answer cannot land on
 * another record.
 */
export async function sendFromForm<T extends object>(
  request: Observable<T>,
  destroyRef: DestroyRef,
  succeeded: (answer: T) => void,
) {
  try {
    const answer = await firstValueFrom(request.pipe(takeUntilDestroyed(destroyRef)), {
      defaultValue: null,
    });
    if (answer) succeeded(answer);
    return undefined;
  } catch (error) {
    return { kind: 'server', message: errorMessage(error) };
  }
}
