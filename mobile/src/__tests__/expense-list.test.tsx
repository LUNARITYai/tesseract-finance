import '@testing-library/jest-dom';
import { expect, test } from '@rstest/core';
import { fireEvent } from '@lynx-js/react/testing-library';

import { renderApp } from '../test/renderApp.js';
import type { Answer } from '../test/renderApp.js';
import { category, expense, expensePage } from '../test/fixtures.js';

const groceries = category({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Groceries' });

function api(items = [expense()], extra: Answer = () => ({ status: 404 })): Answer {
  return (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/expenses') return { body: expensePage(items) };
    if (url.pathname === '/api/v1/categories') return { body: [groceries] };
    return extra(request);
  };
}

test('opening the app requests the first page of Expenses', async () => {
  const { requests, findByText } = renderApp('/', api([expense({ description: 'Milk' })]));

  expect(await findByText('Milk')).toBeInTheDocument();
  const listRequests = requests.filter((r) => new URL(r.url).pathname === '/api/v1/expenses');
  expect(listRequests).toHaveLength(1);
  const query = new URL(listRequests[0].url).searchParams;
  expect(query.get('limit')).toBe('20');
  expect(query.get('offset')).toBe('0');
});

test('an Expense shows amount with currency, date, Category name, Tag names and description', async () => {
  const { findByText } = renderApp(
    '/',
    api([
      expense({
        amount: '12.50',
        currency: 'EUR',
        date: '2026-11-30',
        description: 'Bread and milk',
        category_id: groceries.id,
        tags: [
          { id: '00000000-0000-4000-8000-0000000000a1', name: 'Berlin trip' },
          { id: '00000000-0000-4000-8000-0000000000a2', name: 'Work' },
        ],
      }),
    ]),
  );

  expect(await findByText('12.50 EUR')).toBeInTheDocument();
  expect(await findByText('2026-11-30')).toBeInTheDocument();
  expect(await findByText('Groceries')).toBeInTheDocument();
  expect(await findByText('Berlin trip')).toBeInTheDocument();
  expect(await findByText('Work')).toBeInTheDocument();
  expect(await findByText('Bread and milk')).toBeInTheDocument();
});

test('Expenses are shown in the API order', async () => {
  const { findByText, container } = renderApp(
    '/',
    api([
      expense({ id: '00000000-0000-4000-8000-0000000000e2', description: 'Newest', date: '2026-12-05' }),
      expense({ id: '00000000-0000-4000-8000-0000000000e3', description: 'Oldest', date: '2026-11-01' }),
    ]),
  );

  await findByText('Newest');
  const text = container.textContent ?? '';
  expect(text.indexOf('Newest')).toBeLessThan(text.indexOf('Oldest'));
});

test('an Expense without a Category shows no Category name', async () => {
  const { findByText, queryByText } = renderApp('/', api([expense({ description: 'Gift' })]));

  await findByText('Gift');
  expect(queryByText('Groceries')).not.toBeInTheDocument();
});

test('a Planned expense is marked, an ordinary one is not', async () => {
  const { findAllByText, findByText } = renderApp(
    '/',
    api([
      expense({ id: '00000000-0000-4000-8000-0000000000e2', description: 'Laptop', is_planned: true }),
      expense({ id: '00000000-0000-4000-8000-0000000000e3', description: 'Bread' }),
    ]),
  );

  await findByText('Bread');
  expect(await findAllByText('Planned')).toHaveLength(1);
});

test('an unreachable API shows a message and Try again requests the list again', async () => {
  let reachable = false;
  const { findByText, requests } = renderApp('/', (request) => {
    if (!reachable) throw new TypeError('Network request failed');
    return api([expense({ description: 'Milk' })])(request);
  });

  expect(await findByText('Cannot reach the API')).toBeInTheDocument();
  const before = requests.filter((r) => r.url.includes('/expenses')).length;

  reachable = true;
  fireEvent.tap(await findByText('Try again'));

  expect(await findByText('Milk')).toBeInTheDocument();
  expect(requests.filter((r) => r.url.includes('/expenses')).length).toBe(before + 1);
});
