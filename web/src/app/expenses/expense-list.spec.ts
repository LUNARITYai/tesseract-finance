import { Location } from '@angular/common';
import { HttpRequest } from '@angular/common/http';
import { HttpTestingController, TestRequest } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { aCategory, anExpense, anExpensePage, aTag } from '../../testing/fixtures';
import { renderRoute } from '../../testing/render-route';

const isExpenseList = (request: HttpRequest<unknown>) =>
  request.method === 'GET' && request.url === '/api/v1/expenses';

/** Answers the two lookups the page makes once, for the dropdowns and Category names. */
function answerLookup(api: HttpTestingController) {
  api
    .expectOne('/api/v1/categories')
    .flush([aCategory(), aCategory({ id: 'travel', name: 'Travel', is_global: false })]);
  api.expectOne('/api/v1/tags').flush([aTag(), aTag({ id: 'work', name: 'Work' })]);
}

function field<E extends HTMLInputElement | HTMLSelectElement>(page: HTMLElement, label: string) {
  const match = [...page.querySelectorAll('label')].find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return match!.querySelector('input, select') as E;
}

/** Types or picks a value the way a user does, firing the event the form listens to. */
function enter(page: HTMLElement, label: string, value: string) {
  const control = field(page, label);
  control.value = value;
  control.dispatchEvent(new Event('input'));
}

function button(page: HTMLElement, name: string) {
  return [...page.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
}

/** Opens the Expense list, answers its requests and waits for the page to show them. */
async function openList(url: string, list = anExpensePage([anExpense()])) {
  const rendered = await renderRoute(url);
  answerLookup(rendered.api);
  rendered.api.expectOne(isExpenseList).flush(list);
  await rendered.settle();
  const router = TestBed.inject(Router);
  // Bootstrap does this in the real app: without it, back and forward go unheard.
  router.setUpLocationChangeListener();

  /** After an action that changes the URL: returns the request the page then makes. */
  async function nextRequest(expectedUrl: string) {
    await vi.waitFor(() => expect(router.url).toBe(expectedUrl));
    TestBed.tick();
    return rendered.api.expectOne(isExpenseList);
  }

  return { ...rendered, router, location: TestBed.inject(Location), nextRequest };
}

function queryOf(request: TestRequest) {
  const { params } = request.request;
  return Object.fromEntries(params.keys().map((key) => [key, params.get(key)]));
}

function rows(page: HTMLElement) {
  return [...page.querySelectorAll('tbody tr')].map((row) =>
    [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim()),
  );
}

describe('/expenses', () => {
  it('lists Expenses with amount, currency, Category name, Tag names and description', async () => {
    const { api, page, settle } = await renderRoute('/expenses');
    answerLookup(api);
    api.expectOne(isExpenseList).flush(
      anExpensePage([
        anExpense({
          id: 'train',
          date: '2026-12-11',
          amount: '89.00',
          currency: 'EUR',
          category_id: 'travel',
          tags: [
            { id: 'trip', name: 'Trip' },
            { id: 'work', name: 'Work' },
          ],
          description: 'Train to Berlin',
        }),
        anExpense({ id: 'bread', date: '2026-12-10', amount: '7.20' }),
      ]),
    );
    await settle();

    expect(rows(page())).toEqual([
      ['2026-12-11', '89.00 EUR', 'Travel', 'Trip, Work', 'Train to Berlin', ''],
      ['2026-12-10', '7.20 PLN', '', '', '', ''],
    ]);
  });

  it('links each Expense to its page, and to its Receipt when it came from one', async () => {
    const { api, page, settle } = await renderRoute('/expenses');
    answerLookup(api);
    api
      .expectOne(isExpenseList)
      .flush(
        anExpensePage([
          anExpense({ id: 'from-photo', receipt_id: 'abc' }),
          anExpense({ id: 'by-hand' }),
        ]),
      );
    await settle();

    const links = [...page().querySelectorAll('tbody a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/expenses/from-photo', '/receipts/abc', '/expenses/by-hand']);
  });

  it('says so when there are no Expenses', async () => {
    const { api, page, settle } = await renderRoute('/expenses');
    answerLookup(api);
    api.expectOne(isExpenseList).flush(anExpensePage([]));
    await settle();

    expect(page().textContent).toContain('No Expenses found.');
    expect(page().querySelector('table')).toBeNull();
  });

  it('shows why the list or a lookup failed', async () => {
    const { api, page, settle } = await renderRoute('/expenses');
    api
      .expectOne('/api/v1/categories')
      .flush({ detail: 'No categories today' }, { status: 500, statusText: 'Server Error' });
    api.expectOne('/api/v1/tags').flush([]);
    api
      .expectOne(isExpenseList)
      .flush({ detail: 'Bad filter' }, { status: 422, statusText: 'Unprocessable Content' });
    await settle();

    const alerts = [...page().querySelectorAll('[role="alert"]')].map((a) => a.textContent?.trim());
    expect(alerts).toEqual(['Bad filter', 'No categories today']);
  });
});

describe('/expenses filters', () => {
  const everyFilter =
    'start_date=2026-12-01&end_date=2026-12-31&category_id=travel&tag_id=work&currency=EUR&is_planned=false';

  it('asks for the first page without any filter', async () => {
    const { api } = await renderRoute('/expenses');

    expect(queryOf(api.expectOne(isExpenseList))).toEqual({ limit: '20', offset: '0' });
  });

  it('restores filters from the URL into the request and the form', async () => {
    const { api, page, settle } = await renderRoute(`/expenses?${everyFilter}`);
    const request = api.expectOne(isExpenseList);
    expect(queryOf(request)).toEqual({
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      category_id: 'travel',
      tag_id: 'work',
      currency: 'EUR',
      is_planned: 'false',
      limit: '20',
      offset: '0',
    });
    request.flush(anExpensePage([]));
    answerLookup(api);
    await settle();

    expect(field(page(), 'From').value).toBe('2026-12-01');
    expect(field(page(), 'To').value).toBe('2026-12-31');
    expect(field(page(), 'Category').value).toBe('travel');
    expect(field(page(), 'Tag').value).toBe('work');
    expect(field(page(), 'Currency').value).toBe('EUR');
    expect(field(page(), 'Planned').value).toBe('false');
  });
});

describe('/expenses applying filters', () => {
  it('puts the chosen filters in the URL and asks the API for them', async () => {
    const { page, nextRequest, settle } = await openList('/expenses');

    enter(page(), 'From', '2026-12-01');
    enter(page(), 'To', '2026-12-31');
    enter(page(), 'Category', 'travel');
    enter(page(), 'Tag', 'work');
    enter(page(), 'Currency', ' eur ');
    enter(page(), 'Planned', 'true');
    button(page(), 'Apply filters').click();

    const request = await nextRequest(
      '/expenses?start_date=2026-12-01&end_date=2026-12-31&category_id=travel&tag_id=work&currency=EUR&is_planned=true',
    );
    expect(queryOf(request)).toEqual({
      start_date: '2026-12-01',
      end_date: '2026-12-31',
      category_id: 'travel',
      tag_id: 'work',
      currency: 'EUR',
      is_planned: 'true',
      limit: '20',
      offset: '0',
    });
    request.flush(anExpensePage([]));
    await settle();
  });

  it('starts from the first page again', async () => {
    const { page, nextRequest } = await openList('/expenses?offset=20');

    enter(page(), 'Planned', 'false');
    button(page(), 'Apply filters').click();

    const request = await nextRequest('/expenses?is_planned=false');
    expect(queryOf(request)).toEqual({ is_planned: 'false', limit: '20', offset: '0' });
  });

  it('restores the earlier filters on back and forward', async () => {
    const { page, location, nextRequest, settle } = await openList('/expenses?currency=EUR');
    enter(page(), 'Currency', 'USD');
    button(page(), 'Apply filters').click();
    (await nextRequest('/expenses?currency=USD')).flush(anExpensePage([]));
    await settle();

    location.back();
    const back = await nextRequest('/expenses?currency=EUR');
    expect(queryOf(back)).toMatchObject({ currency: 'EUR' });
    back.flush(anExpensePage([]));
    await settle();
    expect(field(page(), 'Currency').value).toBe('EUR');

    location.forward();
    (await nextRequest('/expenses?currency=USD')).flush(anExpensePage([]));
    await settle();
    expect(field(page(), 'Currency').value).toBe('USD');
  });

  it('clears the fields and the URL', async () => {
    const { page, nextRequest, settle } = await openList('/expenses?currency=EUR&tag_id=work');

    button(page(), 'Clear').click();

    const request = await nextRequest('/expenses');
    expect(queryOf(request)).toEqual({ limit: '20', offset: '0' });
    request.flush(anExpensePage([]));
    await settle();
    expect(field(page(), 'Currency').value).toBe('');
    expect(field(page(), 'Tag').value).toBe('');
  });

  it('refuses a currency that is not three letters, without asking the API', async () => {
    const { api, page, router, settle } = await openList('/expenses');

    enter(page(), 'Currency', 'EU');
    button(page(), 'Apply filters').click();
    await settle();

    expect(page().textContent).toContain('Currency is three letters');
    expect(router.url).toBe('/expenses');
    api.expectNone(isExpenseList);
  });
});

describe('/expenses pagination', () => {
  const someExpenses = (count: number) =>
    Array.from({ length: count }, (_, i) => anExpense({ id: `expense-${i}` }));
  const link = (page: HTMLElement, name: string) =>
    [...page.querySelectorAll('a')].find((a) => a.textContent?.trim() === name);

  it('pages forwards and back through the matches, keeping the filters', async () => {
    const { page, nextRequest, settle } = await openList(
      '/expenses?currency=PLN',
      anExpensePage(someExpenses(20), { total: 45 }),
    );
    expect(page().textContent).toContain('1–20 of 45');
    expect(link(page(), 'Previous')).toBeUndefined();

    link(page(), 'Next')!.click();
    const second = await nextRequest('/expenses?currency=PLN&offset=20');
    expect(queryOf(second)).toEqual({ currency: 'PLN', limit: '20', offset: '20' });
    second.flush(anExpensePage(someExpenses(20), { total: 45, offset: 20 }));
    await settle();
    expect(page().textContent).toContain('21–40 of 45');

    link(page(), 'Previous')!.click();
    const first = await nextRequest('/expenses?currency=PLN');
    expect(queryOf(first)).toEqual({ currency: 'PLN', limit: '20', offset: '0' });
  });

  it('restores the page from the URL and offers no Next on the last one', async () => {
    const { api, page, settle } = await renderRoute('/expenses?offset=40');
    answerLookup(api);
    const request = api.expectOne(isExpenseList);
    expect(queryOf(request)).toEqual({ limit: '20', offset: '40' });
    request.flush(anExpensePage(someExpenses(5), { total: 45, offset: 40 }));
    await settle();

    expect(page().textContent).toContain('41–45 of 45');
    expect(link(page(), 'Next')).toBeUndefined();
    expect(link(page(), 'Previous')!.getAttribute('href')).toBe('/expenses?offset=20');
  });

  it('leads back to the last page from past the end', async () => {
    const { page } = await openList(
      '/expenses?offset=60',
      anExpensePage([], { total: 45, offset: 60 }),
    );

    expect(page().textContent).toContain('No Expenses on this page. 45 in total.');
    expect(link(page(), 'Previous')!.getAttribute('href')).toBe('/expenses?offset=40');
  });

  it('starts at the first page when the offset is not a number', async () => {
    const { api } = await renderRoute('/expenses?offset=abc');

    expect(queryOf(api.expectOne(isExpenseList))).toEqual({ limit: '20', offset: '0' });
  });
});

describe('/expenses/:id', () => {
  it('shows a placeholder naming the Expense', async () => {
    const { page, settle } = await renderRoute('/expenses/abc');
    await settle();

    expect(page().textContent).toContain('abc');
  });
});
