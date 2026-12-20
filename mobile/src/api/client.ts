import type { components } from './schema.js';

/** Set at build time from `API_BASE_URL`; see README. */
declare const API_BASE_URL: string;

export type FieldError = components['schemas']['FieldError'];

/** The API cannot be reached: no network, wrong address, API down. */
export class UnreachableError extends Error {
  constructor() {
    super('Cannot reach the API');
    this.name = 'UnreachableError';
  }
}

/** `404`: the thing asked for does not exist. */
export class NotFoundError extends Error {
  constructor() {
    super('Not found');
    this.name = 'NotFoundError';
  }
}

/** `422` with a `loc`/`msg` list: field errors, keyed by the last part of `loc`. */
export class ValidationError extends Error {
  constructor(readonly fields: FieldError[]) {
    super('Validation failed');
    this.name = 'ValidationError';
  }
}

/** An error in the `{detail, code}` shape (`422` or `409`). */
export class CodedError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly detail: string,
  ) {
    super(detail);
    this.name = 'CodedError';
  }
}

/** Any other non-2xx answer. */
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`The API answered ${status}`);
    this.name = 'HttpError';
  }
}

export type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
};

function url(path: string, query: ApiRequestOptions['query']): string {
  const base = API_BASE_URL.replace(/\/+$/, '');
  const pairs = Object.entries(query ?? {})
    .filter((entry): entry is [string, string | number | boolean] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  return `${base}${path}${pairs.length > 0 ? `?${pairs.join('&')}` : ''}`;
}

async function failure(status: number, response: { json(): Promise<unknown> }): Promise<Error> {
  if (status === 404) return new NotFoundError();
  let body: { detail?: unknown; code?: unknown } | null;
  try {
    body = (await response.json()) as typeof body;
  } catch {
    return new HttpError(status);
  }
  const { detail, code } = body ?? {};
  // `{detail, code}` is a CodedError whatever the status; a `loc`/`msg` list is field errors, `422` only.
  if ((status === 422 || status === 409) && typeof detail === 'string' && typeof code === 'string') {
    return new CodedError(status, code, detail);
  }
  if (status === 422 && Array.isArray(detail)) return new ValidationError(detail as FieldError[]);
  return new HttpError(status);
}

/** JSON in, JSON out, over Lynx `fetch`. Non-2xx answers and network failures become typed errors. */
export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body } = options;
  let response;
  try {
    response = await fetch(url(path, query), {
      method,
      headers: body === undefined ? { Accept: 'application/json' } : { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new UnreachableError();
  }
  if (!response.ok) throw await failure(response.status, response);
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
