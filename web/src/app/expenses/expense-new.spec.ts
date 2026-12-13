import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { FAILURES } from '../../testing/failures';
import { anExpense, anExpensePage } from '../../testing/fixtures';
import { enter, field, messages, pickTags, submit } from '../../testing/form-controls';
import { answerLookup } from '../../testing/lookup-requests';
import { renderRoute } from '../../testing/render-route';

const url = '/api/v1/expenses';

const selected = (page: HTMLElement, label: string) =>
  [...field<HTMLSelectElement>(page, label).selectedOptions].map((o) => o.textContent!.trim());

/** `/expenses/new` with its dropdowns filled. */
async function openForm() {
  const rendered = await renderRoute('/expenses/new');
  answerLookup(rendered.api);
  await rendered.settle();
  return rendered;
}

/** The POST request the page is waiting on. */
const post = (api: HttpTestingController) =>
  vi.waitFor(() => api.expectOne({ method: 'POST', url }));

describe('/expenses/new', () => {
  // Only the date is faked: the form's own timers must keep running.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // Just after midnight, when the date in UTC may still be yesterday's.
    vi.setSystemTime(new Date(2026, 0, 5, 0, 30));
  });
  afterEach(() => vi.useRealTimers());

  it('is reached from the Expense list', async () => {
    const { api, page, settle } = await renderRoute('/expenses');
    answerLookup(api);
    api.expectOne((request) => request.url === url).flush(anExpensePage([]));
    await settle();

    const link = [...page().querySelectorAll('a')].find((a) => a.textContent === 'New Expense')!;
    link.click();

    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/expenses/new'));
    TestBed.tick();
    answerLookup(api);
  });

  it('opens with PLN, today, not Planned, no Category and no Tags', async () => {
    const { page } = await openForm();

    expect(field(page(), 'Amount').value).toBe('');
    expect(field(page(), 'Currency').value).toBe('PLN');
    expect(field(page(), 'Date').value).toBe('2026-01-05');
    expect(field(page(), 'Description').value).toBe('');
    expect(field(page(), 'Source URL').value).toBe('');
    expect(field(page(), 'Planned').checked).toBe(false);
    expect(selected(page(), 'Category')).toEqual(['None']);
    expect(selected(page(), 'Tags')).toEqual([]);
  });

  it('sends only the required fields when nothing else was set', async () => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Amount', ' 12.50 ');
    enter(page(), 'Description', '   ');
    await settle();
    submit(page());

    expect((await post(api)).request.body).toEqual({
      amount: '12.50',
      currency: 'PLN',
      date: '2026-01-05',
    });
  });

  it('sends the optional fields that were set, then opens the new Expense', async () => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Amount', '89.00');
    enter(page(), 'Currency', 'eur');
    enter(page(), 'Date', '2026-12-01');
    enter(page(), 'Description', ' Train ');
    enter(page(), 'Source URL', 'https://example.com/ticket');
    field(page(), 'Planned').click();
    enter(page(), 'Category', 'travel');
    pickTags(page(), 'trip', 'work');
    await settle();
    submit(page());

    const request = await post(api);
    expect(request.request.body).toEqual({
      amount: '89.00',
      currency: 'EUR',
      date: '2026-12-01',
      description: 'Train',
      source_url: 'https://example.com/ticket',
      is_planned: true,
      category_id: 'travel',
      tag_ids: ['trip', 'work'],
    });
    request.flush(anExpense({ id: 'abc' }), { status: 201, statusText: 'Created' });

    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/expenses/abc'));
    TestBed.tick();
    api.expectOne(`${url}/abc`);
  });

  it('requires an amount, currency and date the API would accept', async () => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Currency', '');
    enter(page(), 'Date', '');
    await settle();
    submit(page());
    await settle();
    expect(messages(page())).toEqual([
      'Amount is required',
      'Currency is required',
      'Date is required',
    ]);

    enter(page(), 'Amount', '12,50');
    enter(page(), 'Currency', 'zł');
    enter(page(), 'Date', '2026-12-01');
    enter(page(), 'Description', 'x'.repeat(501));
    await settle();
    submit(page());
    await settle();
    expect(messages(page())).toEqual([
      'Amount is a number above 0 with at most two decimals, such as 12.50',
      'Currency is three letters',
      'Description is at most 500 characters',
    ]);
    api.expectNone(url);
  });

  it('takes a currency of only spaces for a missing one', async () => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Amount', '1.00');
    enter(page(), 'Currency', '   ');
    await settle();
    submit(page());
    await settle();

    expect(messages(page())).toEqual(['Currency is required']);
    api.expectNone(url);
  });

  it('shows a 422 and takes another try', async () => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Amount', '1.00');
    await settle();
    submit(page());
    (await post(api)).flush(
      { detail: 'Unknown category_id', code: 'unprocessable_entity' },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await settle();

    expect(messages(page())).toEqual(['Unknown category_id']);
    expect(field(page(), 'Amount').value).toBe('1.00');

    enter(page(), 'Amount', '2.00');
    await settle();
    expect(messages(page())).toEqual([]);
    submit(page());
    expect((await post(api)).request.body).toMatchObject({ amount: '2.00' });
  });

  it.each(FAILURES)('sends again on the next press after $name', async (failure) => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Amount', '1.00');
    await settle();
    submit(page());
    failure.fail(await post(api));
    await settle();
    expect(messages(page())).toEqual([failure.message]);

    submit(page());
    const retry = await post(api);
    TestBed.tick();
    expect(messages(page())).toEqual([]);
    retry.flush(anExpense({ id: 'abc' }), { status: 201, statusText: 'Created' });

    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/expenses/abc'));
    TestBed.tick();
    api.expectOne(`${url}/abc`);
  });

  it('locks the form while the Expense is being created', async () => {
    const { api, page, settle } = await openForm();
    const fieldset = () => page().querySelector('fieldset')!;
    const button = () => page().querySelector<HTMLButtonElement>('button[type="submit"]')!;

    enter(page(), 'Amount', '1.00');
    await settle();
    submit(page());
    const request = await post(api);
    TestBed.tick();

    expect(fieldset().disabled).toBe(true);
    expect(button().disabled).toBe(true);
    request.flush({ detail: 'Database is away' }, { status: 500, statusText: 'Error' });
    await vi.waitFor(() => expect(fieldset().disabled).toBe(false));
    expect(button().disabled).toBe(false);
  });
});
