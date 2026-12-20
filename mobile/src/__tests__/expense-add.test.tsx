import '@testing-library/jest-dom';
import { afterEach, expect, test } from '@rstest/core';
import { fireEvent } from '@lynx-js/react/testing-library';

import { renderApp } from '../test/renderApp.js';
import type { Answer } from '../test/renderApp.js';
import { typeInto } from '../test/events.js';
import { category, expense, expensePage } from '../test/fixtures.js';

const groceries = category({ id: '00000000-0000-4000-8000-0000000000c1', name: 'Groceries' });
const transport = category({ id: '00000000-0000-4000-8000-0000000000c2', name: 'Transport', is_global: false });
const trip = { id: '00000000-0000-4000-8000-0000000000a1', name: 'Berlin trip', created_at: '2026-12-01T10:00:00Z' };
const work = { id: '00000000-0000-4000-8000-0000000000a2', name: 'Work', created_at: '2026-12-01T10:00:00Z' };

function localDate(daysAgo = 0): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The API with some Categories and Tags; `onCreate` answers `POST /expenses`. */
function api(onCreate: Answer = () => ({ status: 201, body: expense() }), listed = [expense()]): Answer {
  return (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/expenses' && request.method === 'POST') return onCreate(request);
    if (url.pathname === '/api/v1/expenses') return { body: expensePage(listed) };
    if (url.pathname === '/api/v1/categories') return { body: [groceries, transport] };
    if (url.pathname === '/api/v1/tags') return { body: [trip, work] };
    return { status: 404 };
  };
}

const field = (container: Element, id: string) => container.querySelector(`[data-testid="${id}"]`) as Element;
const value = (container: Element, id: string) => field(container, id).getAttribute('value');

test('the list has an add action that opens the form with its defaults', async () => {
  const { findByText, container } = renderApp('/', api());

  fireEvent.tap(await findByText('Add Expense'));

  expect(await findByText('New Expense')).toBeInTheDocument();
  expect(value(container, 'currency')).toBe('PLN');
  expect(value(container, 'date')).toBe(localDate());
});

test('Yesterday and Today set the date', async () => {
  const { findByText, container } = renderApp('/expenses/new', api());

  fireEvent.tap(await findByText('Yesterday'));
  expect(value(container, 'date')).toBe(localDate(1));

  fireEvent.tap(await findByText('Today'));
  expect(value(container, 'date')).toBe(localDate());
});

const posts = (requests: { method: string; body: unknown }[]) => requests.filter((r) => r.method === 'POST');

test('the empty list offers to add the first Expense', async () => {
  const { findByText } = renderApp('/', api(undefined, []));

  fireEvent.tap(await findByText('Add your first Expense'));

  expect(await findByText('New Expense')).toBeInTheDocument();
});

test('saving sends the typed Expense, then the list shows the new Expense', async () => {
  let created = false;
  const { findByText, container, requests } = renderApp('/', (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/api/v1/expenses' && request.method === 'GET' && created) {
      return { body: expensePage([expense({ description: 'Tram ticket', amount: '3.40' })]) };
    }
    return api((r) => {
      created = true;
      return { status: 201, body: expense({ ...(r.body as object) } as never) };
    })(request);
  });

  fireEvent.tap(await findByText('Add Expense'));
  await findByText('New Expense');
  typeInto(field(container, 'amount'), '3,40');
  typeInto(field(container, 'currency'), 'eur');
  typeInto(field(container, 'date'), '2026-12-02');
  typeInto(field(container, 'description'), '  Tram ticket ');
  fireEvent.tap(await findByText('Transport'));
  fireEvent.tap(await findByText('Berlin trip'));
  fireEvent.tap(await findByText('Work'));
  fireEvent.tap(await findByText('Planned'));
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('Tram ticket')).toBeInTheDocument();
  expect(posts(requests)).toHaveLength(1);
  expect(posts(requests)[0].body).toEqual({
    amount: '3.40',
    currency: 'EUR',
    date: '2026-12-02',
    description: 'Tram ticket',
    category_id: transport.id,
    tag_ids: [trip.id, work.id],
    is_planned: true,
  });
});

test('a Category can be unchosen, and an untouched form sends no Category, Tags or description', async () => {
  const { findByText, container, requests } = renderApp('/expenses/new', api());

  typeInto(field(container, 'amount'), '10');
  fireEvent.tap(await findByText('Groceries'));
  fireEvent.tap(await findByText('Groceries'));
  fireEvent.tap(await findByText('Save'));

  await findByText('Add Expense');
  expect(posts(requests)[0].body).toEqual({
    amount: '10',
    currency: 'PLN',
    date: localDate(),
    description: null,
    category_id: null,
    tag_ids: [],
    is_planned: false,
  });
});

test.each([
  ['', 'Enter an amount'],
  ['0', 'The amount must be above 0'],
  ['-5', 'The amount must be above 0'],
  ['1.234', 'At most two decimals'],
  ['abc', 'The amount must be a number'],
])('amount "%s" is stopped with "%s" and nothing is sent', async (amount, message) => {
  const { findByText, container, requests } = renderApp('/expenses/new', api());

  typeInto(field(container, 'amount'), amount);
  fireEvent.tap(await findByText('Save'));

  expect(await findByText(message)).toBeInTheDocument();
  expect(posts(requests)).toHaveLength(0);
});

test.each([
  ['currency', 'EU', 'The currency is three letters'],
  ['currency', 'E1R', 'The currency is three letters'],
  ['date', '2026-1-5', 'Use the form YYYY-MM-DD'],
  ['date', '2026-02-30', 'This is not a real date'],
  ['description', 'x'.repeat(501), 'At most 500 characters'],
])('%s "%.12s" is stopped with "%s" and nothing is sent', async (name, text, message) => {
  const { findByText, container, requests } = renderApp('/expenses/new', api());

  typeInto(field(container, 'amount'), '5');
  typeInto(field(container, name), text);
  fireEvent.tap(await findByText('Save'));

  expect(await findByText(message)).toBeInTheDocument();
  expect(posts(requests)).toHaveLength(0);
});

test('a 422 shows each message under its field, and fixing the field sends again', async () => {
  let attempt = 0;
  const { findByText, container, requests } = renderApp(
    '/expenses/new',
    api((request) => {
      attempt += 1;
      if (attempt === 1) {
        return {
          status: 422,
          body: {
            detail: [
              { loc: ['body', 'amount'], msg: 'Too large for the API', type: 'value_error' },
              { loc: ['body', 'tag_ids', 0], msg: 'Unknown Tag', type: 'value_error' },
            ],
          },
        };
      }
      return { status: 201, body: expense(request.body as never) };
    }),
  );

  typeInto(field(container, 'amount'), '99999999');
  typeInto(field(container, 'description'), 'Kept text');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('Too large for the API')).toBeInTheDocument();
  expect(await findByText('Unknown Tag')).toBeInTheDocument();

  typeInto(field(container, 'amount'), '12');
  fireEvent.tap(await findByText('Save'));

  await findByText('Add Expense');
  expect(posts(requests)).toHaveLength(2);
  expect(posts(requests)[1].body).toMatchObject({ amount: '12', description: 'Kept text' });
});

test('an error that belongs to no field shows above the form', async () => {
  const { findByText, container } = renderApp(
    '/expenses/new',
    api(() => ({ status: 422, body: { detail: 'Category is not available', code: 'category_unavailable' } })),
  );

  typeInto(field(container, 'amount'), '5');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('Category is not available')).toBeInTheDocument();
  expect(await findByText('New Expense')).toBeInTheDocument();
});

test('an unreachable API shows a message above the form and the form can be sent again', async () => {
  let reachable = false;
  const { findByText, container } = renderApp('/expenses/new', (request) => {
    if (request.method === 'POST' && !reachable) throw new TypeError('Network request failed');
    return api()(request);
  });

  typeInto(field(container, 'amount'), '5');
  fireEvent.tap(await findByText('Save'));
  expect(await findByText(/Cannot reach the API/)).toBeInTheDocument();

  reachable = true;
  fireEvent.tap(await findByText('Save'));
  await findByText('Add Expense');
});

test('a double tap on Save sends one request', async () => {
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { findByText, container, requests } = renderApp('/expenses/new', async (request) => {
    if (request.method === 'POST') {
      await gate;
      return { status: 201, body: expense() };
    }
    return api()(request);
  });

  typeInto(field(container, 'amount'), '5');
  const save = await findByText('Save');
  fireEvent.tap(save);
  fireEvent.tap(save);
  fireEvent.tap(save);
  expect(await findByText('Saving…')).toBeInTheDocument();
  release();

  await findByText('Add Expense');
  expect(posts(requests)).toHaveLength(1);
});

test.each([
  ['amount', '0', 'The amount must be above 0'],
  ['amount', '-5', 'The amount must be above 0'],
  ['amount', '1.234', 'At most two decimals'],
  ['currency', 'PL', 'The currency is three letters'],
  ['currency', 'P1N', 'The currency is three letters'],
  ['date', '2026-02-30', 'This is not a real date'],
  ['description', 'x'.repeat(501), 'At most 500 characters'],
])('a %s of %j is refused before anything is sent', async (id, typed, message) => {
  const { findByText, container, requests } = renderApp('/expenses/new', api());

  typeInto(field(container, 'amount'), id === 'amount' ? typed : '5');
  if (id !== 'amount') typeInto(field(container, id), typed);
  fireEvent.tap(await findByText('Save'));

  expect(await findByText(message)).toBeInTheDocument();
  expect(posts(requests)).toHaveLength(0);
});

test('the description input allows exactly the 500 characters the rule allows', async () => {
  const { findByText, container } = renderApp('/expenses/new', api());

  await findByText('New Expense');

  expect(field(container, 'description').getAttribute('maxlength')).toBe('500');
});

test('Today is the local date, not the UTC date', async () => {
  const realTZ = process.env.TZ;
  const RealDate = Date;
  // 2026-12-19 12:00 UTC is already the 20th at UTC+14.
  const now = RealDate.UTC(2026, 11, 19, 12, 0, 0);
  process.env.TZ = 'Pacific/Kiritimati';
  globalThis.Date = class extends RealDate {
    constructor(...args: unknown[]) {
      super(...((args.length === 0 ? [now] : args) as [number]));
    }
    static now() {
      return now;
    }
  } as DateConstructor;
  restore = () => {
    globalThis.Date = RealDate;
    if (realTZ === undefined) delete process.env.TZ;
    else process.env.TZ = realTZ;
  };

  const { findByText, container } = renderApp('/expenses/new', api());
  fireEvent.tap(await findByText('Yesterday'));
  expect(value(container, 'date')).toBe('2026-12-19');
  fireEvent.tap(await findByText('Today'));
  expect(value(container, 'date')).toBe('2026-12-20');
});

let restore = () => {};
afterEach(() => restore());

test('a 404 on save says the Expense no longer exists', async () => {
  const { findByText, container } = renderApp('/expenses/new', api(() => ({ status: 404 })));

  typeInto(field(container, 'amount'), '5');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('This Expense no longer exists.')).toBeInTheDocument();
});

test('a 409 in the {detail, code} shape shows its detail above the form', async () => {
  const { findByText, container } = renderApp(
    '/expenses/new',
    api(() => ({ status: 409, body: { detail: 'Receipt already confirmed', code: 'receipt_confirmed' } })),
  );

  typeInto(field(container, 'amount'), '5');
  fireEvent.tap(await findByText('Save'));

  expect(await findByText('Receipt already confirmed')).toBeInTheDocument();
});
