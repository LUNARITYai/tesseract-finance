import '@testing-library/jest-dom';
import { expect, test } from '@rstest/core';
import { createEvent, fireEvent, waitFor } from '@lynx-js/react/testing-library';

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

/** An API with `total` Expenses described "Expense 1".."Expense N", served by limit/offset. */
function pagedApi(total: number): Answer {
  const all = Array.from({ length: total }, (_, i) =>
    expense({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, description: `Expense ${i + 1}` }),
  );
  return (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/categories') return { body: [groceries] };
    const limit = Number(url.searchParams.get('limit'));
    const offset = Number(url.searchParams.get('offset'));
    return { body: expensePage(all.slice(offset, offset + limit), { total, limit, offset }) };
  };
}

const fire = (container: HTMLElement, selector: string, name: string) => {
  const element = container.querySelector(selector)!;
  element.dispatchEvent(createEvent(`bindEvent:${name}`, element, { eventType: 'bindEvent', eventName: name }));
};
const scrollToEnd = (container: HTMLElement) => fire(container, 'scroll-view', 'scrolltolower');
const pullDown = (container: HTMLElement) => fire(container, 'refresh', 'startrefresh');

const expenseOffsets = (requests: { url: string }[]) =>
  requests.filter((r) => r.url.includes('/expenses')).map((r) => new URL(r.url).searchParams.get('offset'));

test('reaching the end of the list requests the next page and appends it', async () => {
  const { findByText, container, requests } = renderApp('/', pagedApi(45));

  await findByText('Expense 1');
  scrollToEnd(container);

  expect(await findByText('Expense 21')).toBeInTheDocument();
  expect(await findByText('Expense 1')).toBeInTheDocument();
  expect(expenseOffsets(requests)).toEqual(['0', '20']);
});

test('no request is made once all Expenses are shown', async () => {
  const { findByText, container, requests } = renderApp('/', pagedApi(25));

  await findByText('Expense 1');
  scrollToEnd(container);
  await findByText('Expense 25');
  scrollToEnd(container);
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(expenseOffsets(requests)).toEqual(['0', '20']);
});

test('pulling the list down requests the first page again and shows the fresh list', async () => {
  let fresh = false;
  const stale = pagedApi(2);
  const { findByText, queryByText, container, requests, uiMethods } = renderApp('/', (request) => {
    if (fresh && request.url.includes('/expenses')) {
      return { body: expensePage([expense({ id: '00000000-0000-4000-8000-0000000000f1', description: 'Brand new' })]) };
    }
    return stale(request);
  });

  await findByText('Expense 1');
  fresh = true;
  pullDown(container);

  expect(await findByText('Brand new')).toBeInTheDocument();
  expect(queryByText('Expense 1')).not.toBeInTheDocument();
  expect(expenseOffsets(requests)).toEqual(['0', '0']);
  await waitFor(() => expect(uiMethods).toContain('finishRefresh'));
});

test('an empty list shows an empty state whose add action opens the new Expense route', async () => {
  const { findByText, queryByText } = renderApp('/', pagedApi(0));

  expect(await findByText('No Expenses yet')).toBeInTheDocument();
  fireEvent.tap(await findByText('Add your first Expense'));

  expect(queryByText('No Expenses yet')).not.toBeInTheDocument();
  expect(await findByText('New Expense')).toBeInTheDocument();
});

test('pages are followed by the Expenses actually received, not by the page size', async () => {
  const all = Array.from({ length: 25 }, (_, i) =>
    expense({ id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, description: `Expense ${i + 1}` }),
  );
  // This API serves at most 10 per page, whatever limit is asked for.
  const { findByText, container, requests } = renderApp('/', (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/categories') return { body: [groceries] };
    const offset = Number(url.searchParams.get('offset'));
    return { body: expensePage(all.slice(offset, offset + 10), { total: 25, limit: 10, offset }) };
  });

  await findByText('Expense 1');
  scrollToEnd(container);
  await findByText('Expense 11');
  scrollToEnd(container);
  await findByText('Expense 25');

  expect(expenseOffsets(requests)).toEqual(['0', '10', '20']);
});

test('a failed next page keeps the loaded Expenses and offers to try again', async () => {
  let failing = true;
  const paged = pagedApi(45);
  const { findByText, queryByText, container } = renderApp('/', (request) => {
    if (failing && new URL(request.url).searchParams.get('offset') === '20') return { status: 500 };
    return paged(request);
  });

  await findByText('Expense 1');
  scrollToEnd(container);

  expect(await findByText('Could not load more Expenses. Tap to try again')).toBeInTheDocument();
  expect(await findByText('Expense 1')).toBeInTheDocument();
  expect(queryByText('Could not load your Expenses')).toBeNull();

  failing = false;
  fireEvent.tap(await findByText('Could not load more Expenses. Tap to try again'));

  expect(await findByText('Expense 21')).toBeInTheDocument();
});

test('a failing Categories request leaves the list working, and pulling down asks for them again', async () => {
  let failing = true;
  const { findByText, queryByText, container } = renderApp('/', (request) => {
    if (request.url.includes('/categories')) return failing ? { status: 500 } : { body: [groceries] };
    return { body: expensePage([expense({ description: 'Milk', category_id: groceries.id })]) };
  });

  expect(await findByText('Milk')).toBeInTheDocument();
  expect(queryByText('Groceries')).toBeNull();

  failing = false;
  pullDown(container);

  expect(await findByText('Groceries')).toBeInTheDocument();
});
