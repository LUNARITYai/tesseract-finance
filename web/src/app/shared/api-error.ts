import { Component, computed, input } from '@angular/core';

import { errorMessage } from '../api/error-message';

/** Shows why a request failed. Renders nothing while there is no error. */
@Component({
  selector: 'app-api-error',
  template: `
    @if (message(); as message) {
      <p role="alert">{{ message }}</p>
    }
  `,
})
export class ApiError {
  /** A resource's `error()`, or what a mutation threw. */
  readonly error = input<unknown>();

  protected readonly message = computed(() => {
    const error = this.error();
    return error === undefined ? null : errorMessage(error);
  });
}
