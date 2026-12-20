import '@testing-library/jest-dom';
import { expect, test } from '@rstest/core';
import { fireEvent, waitFor } from '@lynx-js/react/testing-library';

import { renderApp } from '../test/renderApp.js';
import type { Answer } from '../test/renderApp.js';
import { typeInto } from '../test/events.js';
import { category, expense, expensePage } from '../test/fixtures.js';

const groceries = category({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Groceries' });
const transport = category({ id: '00000000-0000-4000-8000-0000000000c2', name: 'Transport', is_global: false });
const trip = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Berlin trip', created_at: '2026-12-01T10:00:00Z' };
const work = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Work', created_at: '2026-12-01T10:00:00Z' };

const stored = expense({
  amount: '25.00',
  description: 'Weekly shop',
  category_id: groceries.id,
  tags: [{ id: trip.id, name: trip.name }],
});

/** The API holding `start`; a `PATCH` changes what it holds, and `onPatch` can refuse it instead. */
function api(start = stored, onPatch?: Answer): Answer {
  let current = start;
  return (request) => {
    const url = new URL(request.url);
    const item = `/api/v1/expenses/${current.id}`;
    if (url.pathname === item && request.method === 'PATCH') {
      if (onPatch) return onPatch(request);
      current = { ...current, ...(request.body as object) } as typeof current;
      return { body: current };
    }
    if (url.pathname === item) return { body: current };
    if (url.pathname === '/api/v1/expenses') return { body: expensePage([current]) };
    if (url.pathname === '/api/v1/categories') return { body: [groceries, transport] };
    if (url.pathname === '/api/v1/tags') return { body: [trip, work] };
    return { status: 404 };
  };
}

const field = (container: Element, id: string) => container.querySelector(`[data-testid="${id}"]`) as Element;
const value = (container: Element, id: string) => field(container, id).getAttribute('value');
const patches = (requests: { method: string; url: string; body: unknown }[]) =>
  requests.filter((r) => r.method === 'PATCH');

test('tapping an Expense opens the form filled in from the API', async () => {
  const { findByText, container } = renderApp('/', api());

  fireEvent.tap(await findByText('Weekly shop'));

  expect(await findByText('Edit Expense')).toBeInTheDocument();
  expect(value(container, 'amount')).toBe('25.00');
  expect(value(container, 'currency')).toBe('PLN');
  expect(value(container, 'date')).toBe('2026-12-01');
  expect(value(container, 'description')).toBe('Weekly shop');
});

test('saving sends a PATCH to that Expense only, and the list shows the change', async () => {
  const { findByText, container, requests } = renderApp('/', api());

  fireEvent.tap(await findByText('Weekly shop'));
  await findByText('Edit Expense');
  typeInto(field(container, 'amount'), '30.50');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('30.50 PLN')).toBeInTheDocument();
  const sent = patches(requests);
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toContain(`/api/v1/expenses/${stored.id}`);
  expect(sent[0].body).toMatchObject({ amount: '30.50' });
  expect(sent[0].body).not.toHaveProperty('source_url');
});

test('clearing the description and the Category sends null for both', async () => {
  const { findByText, container, requests } = renderApp('/expenses/' + stored.id, api());

  await findByText('Edit Expense');
  await findByText('Transport');
  typeInto(field(container, 'description'), '');
  fireEvent.tap(await findByText('Groceries'));
  fireEvent.tap(await findByText('Save'));

  await findByText('Add Expense');
  expect(patches(requests)[0].body).toMatchObject({ description: null, category_id: null });
});

test('deselecting and selecting Tags sends the full new set', async () => {
  const { findByText, requests } = renderApp('/expenses/' + stored.id, api());

  await findByText('Edit Expense');
  fireEvent.tap(await findByText('Berlin trip'));
  fireEvent.tap(await findByText('Work'));
  fireEvent.tap(await findByText('Save'));

  await findByText('Add Expense');
  expect(patches(requests)[0].body).toMatchObject({ tag_ids: [work.id] });
});

test('unmarking Planned sends is_planned false and the list no longer marks it', async () => {
  const { findByText, queryByText, requests } = renderApp('/', api({ ...stored, is_planned: true }));

  expect(await findByText('Planned')).toBeInTheDocument();
  fireEvent.tap(await findByText('Weekly shop'));
  await findByText('Edit Expense');
  fireEvent.tap(await findByText('Planned'));
  fireEvent.tap(await findByText('Save'));

  await waitFor(() => expect(queryByText('Planned')).not.toBeInTheDocument());
  expect(patches(requests)[0].body).toMatchObject({ is_planned: false });
});

test('a client-side mistake is shown and nothing is sent', async () => {
  const { findByText, container, requests } = renderApp('/expenses/' + stored.id, api());

  await findByText('Edit Expense');
  typeInto(field(container, 'amount'), '');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('Enter an amount')).toBeInTheDocument();
  expect(patches(requests)).toHaveLength(0);
});

test('a 422 from the API is shown on its field and the form stays open', async () => {
  const { findByText } = renderApp(
    '/expenses/' + stored.id,
    api(stored, () => ({
      status: 422,
      body: { detail: [{ loc: ['body', 'amount'], msg: 'Too many decimals', type: 'value_error' }] },
    })),
  );

  await findByText('Edit Expense');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('Too many decimals')).toBeInTheDocument();
  expect(await findByText('Edit Expense')).toBeInTheDocument();
});

test('a missing Expense says so and offers a way back to the list', async () => {
  const { findByText } = renderApp('/expenses/00000000-0000-4000-8000-00000000dead', api());

  expect(await findByText('This Expense no longer exists')).toBeInTheDocument();
  fireEvent.tap(await findByText('Back to the list'));

  expect(await findByText('Add Expense')).toBeInTheDocument();
});

/** The API holding `stored` until a `DELETE`; `onDelete` can answer it instead. */
function apiWithDelete(onDelete?: Answer): Answer {
  let present = true;
  const base = api();
  return (request) => {
    const url = new URL(request.url);
    const item = `/api/v1/expenses/${stored.id}`;
    if (url.pathname === item && request.method === 'DELETE') {
      if (onDelete) return onDelete(request);
      present = false;
      return { status: 204 };
    }
    if (url.pathname === '/api/v1/expenses' && !present) return { body: expensePage([]) };
    return base(request);
  };
}
const deletes = (requests: { method: string; url: string; body: unknown }[]) =>
  requests.filter((r) => r.method === 'DELETE');

test('confirming the delete dialog sends one DELETE and the list no longer shows the Expense', async () => {
  const { findByText, queryByText, requests } = renderApp('/', apiWithDelete());

  fireEvent.tap(await findByText('Weekly shop'));
  await findByText('Edit Expense');
  fireEvent.tap(await findByText('Delete'));
  expect(await findByText('Delete this Expense?')).toBeInTheDocument();
  expect(deletes(requests)).toHaveLength(0);
  fireEvent.tap(await findByText('Confirm delete'));

  expect(await findByText('No Expenses yet')).toBeInTheDocument();
  expect(queryByText('Edit Expense')).toBeNull();
  expect(queryByText('Weekly shop')).toBeNull();
  const sent = deletes(requests);
  expect(sent).toHaveLength(1);
  expect(sent[0].url).toContain(`/api/v1/expenses/${stored.id}`);
});

test('cancelling the delete dialog sends nothing and keeps the form', async () => {
  const { findByText, queryByText, container, requests } = renderApp('/', apiWithDelete());

  fireEvent.tap(await findByText('Weekly shop'));
  await findByText('Edit Expense');
  typeInto(field(container, 'amount'), '31.00');
  fireEvent.tap(await findByText('Delete'));
  fireEvent.tap(await findByText('Keep'));

  await waitFor(() => expect(queryByText('Delete this Expense?')).toBeNull());
  expect(deletes(requests)).toHaveLength(0);
  expect(value(container, 'amount')).toBe('31.00');
});

test('a 404 on delete also returns to the list', async () => {
  const { findByText, queryByText } = renderApp('/', apiWithDelete(() => ({ status: 404 })));

  fireEvent.tap(await findByText('Weekly shop'));
  await findByText('Edit Expense');
  fireEvent.tap(await findByText('Delete'));
  fireEvent.tap(await findByText('Confirm delete'));

  await waitFor(() => expect(queryByText('Edit Expense')).toBeNull());
});

test('a load failure says the API cannot be reached, Try again loads the Expense, Back leaves', async () => {
  let reachable = false;
  const { findByText } = renderApp('/expenses/' + stored.id, (request) => {
    if (!reachable) throw new TypeError('Network request failed');
    return api()(request);
  });

  expect(await findByText('Cannot reach the API')).toBeInTheDocument();
  reachable = true;
  fireEvent.tap(await findByText('Try again'));

  expect(await findByText('Edit Expense')).toBeInTheDocument();
});

test('a load failure offers a way back to the list', async () => {
  const { findByText } = renderApp('/expenses/' + stored.id, (request) => {
    if (request.url.includes('/expenses/')) return { status: 500 };
    return api()(request);
  });

  expect(await findByText('Could not load this Expense')).toBeInTheDocument();
  fireEvent.tap(await findByText('Back to the list'));

  expect(await findByText('Add Expense')).toBeInTheDocument();
});

test('a 404 on save says the Expense no longer exists and keeps the form', async () => {
  const { findByText } = renderApp('/expenses/' + stored.id, api(stored, () => ({ status: 404 })));

  await findByText('Edit Expense');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('This Expense no longer exists.')).toBeInTheDocument();
  expect(await findByText('Edit Expense')).toBeInTheDocument();
});

test('a failed delete closes the dialog, says why above the form and keeps the form', async () => {
  const { findByText, queryByText, container } = renderApp('/', apiWithDelete(() => ({ status: 500 })));

  fireEvent.tap(await findByText('Weekly shop'));
  await findByText('Edit Expense');
  typeInto(field(container, 'amount'), '31.00');
  fireEvent.tap(await findByText('Delete'));
  fireEvent.tap(await findByText('Confirm delete'));

  expect(await findByText('The API answered 500. Try again.')).toBeInTheDocument();
  await waitFor(() => expect(queryByText('Delete this Expense?')).toBeNull());
  expect(value(container, 'amount')).toBe('31.00');
});
