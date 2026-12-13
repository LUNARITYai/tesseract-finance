import { HttpErrorResponse } from '@angular/common/http';

import { ValidationError } from './models';

/** What the user is told about a failed request. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return 'Something went wrong.';
  }
  // 0: nothing answered. 502 and 504: the dev proxy could not reach the API.
  if ([0, 502, 504].includes(error.status)) {
    return "The API can't be reached. Start it on localhost:8000 and try again.";
  }
  const detail: unknown = error.error?.detail;
  if (typeof detail === 'string') {
    return detail;
  }
  if (Array.isArray(detail)) {
    return (detail as ValidationError[]).map(fieldMessage).join('; ');
  }
  return `The request failed with status ${error.status}.`;
}

/** `loc` starts with where the value was (body, query, path), then names the field. */
function fieldMessage({ loc, msg }: ValidationError): string {
  const field = loc.slice(1).join('.');
  return field ? `${field}: ${msg}` : msg;
}
