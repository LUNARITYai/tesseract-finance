import { DestroyRef, inject, linkedSignal, Signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, Observable } from 'rxjs';

/**
 * Sends a Signal Forms submission's requests: `send` from the action, and show `error` in the
 * template. `error` is why the last one failed, gone at the next send or edit of `model`. It is
 * kept beside the form, because a form that holds an error is invalid and will not submit again.
 * Leaving the page aborts the request, so its answer cannot land on another record.
 */
export function injectFormSender(model: Signal<unknown>) {
  const destroyRef = inject(DestroyRef);
  const error = linkedSignal<unknown, unknown>({ source: model, computation: () => undefined });

  return {
    error: error.asReadonly(),
    async send<T extends object>(
      request: Observable<T>,
      succeeded: (answer: T) => void,
    ): Promise<undefined> {
      error.set(undefined);
      try {
        const answer = await firstValueFrom(request.pipe(takeUntilDestroyed(destroyRef)), {
          defaultValue: null,
        });
        if (answer) succeeded(answer);
      } catch (failure) {
        error.set(failure);
      }
    },
  };
}
