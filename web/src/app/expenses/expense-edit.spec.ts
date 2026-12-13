import { HttpTestingController } from '@angular/common/http/testing';

import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { Expense } from '../api/models';
import { anExpense } from '../../testing/fixtures';
import { FAILURES } from '../../testing/failures';
import { enter, field, messages, pickTags, submit } from '../../testing/form-controls';
import { answerLookup } from '../../testing/lookup-requests';
import { renderRoute } from '../../testing/render-route';

const url = '/api/v1/expenses/abc';

/** `/expenses/abc` with the Expense loaded into the form. */
async function openExpense(expense: Partial<Expense> = {}) {
  const rendered = await renderRoute('/expenses/abc');
  rendered.api.expectOne(url).flush(anExpense({ id: 'abc', ...expense }));
  // The form's requests are sent once the Expense is on the page.
  await vi.waitFor(() => answerLookup(rendered.api));
  await rendered.settle();
  return rendered;
}

const selected = (page: HTMLElement, label: string) =>
  [...field<HTMLSelectElement>(page, label).selectedOptions].map((o) => o.textContent!.trim());

/** The PATCH request the page is waiting on. */
function patch(api: HttpTestingController) {
  return api.expectOne({ method: 'PATCH', url });
}

const save = (page: HTMLElement) => page.querySelector<HTMLButtonElement>('button[type="submit"]')!;

describe('/expenses/:id', () => {
  it('loads the Expense into the form', async () => {
    const { page } = await openExpense({
      amount: '99.90',
      currency: 'EUR',
      date: '2026-12-01',
      description: 'Train',
      source_url: 'https://example.com/ticket',
      is_planned: true,
      category_id: 'travel',
      tags: [{ id: 'work', name: 'Work' }],
    });

    expect(field(page(), 'Amount').value).toBe('99.90');
    expect(field(page(), 'Currency').value).toBe('EUR');
    expect(field(page(), 'Date').value).toBe('2026-12-01');
    expect(field(page(), 'Description').value).toBe('Train');
    expect(field(page(), 'Source URL').value).toBe('https://example.com/ticket');
    expect(field(page(), 'Planned').checked).toBe(true);
    expect(selected(page(), 'Category')).toEqual(['Travel']);
    expect(selected(page(), 'Tags')).toEqual(['Work']);
  });

  // 422: the id in the URL is not a UUID, so no Expense can have it.
  it.each([404, 422])('says the Expense was not found on %i', async (status) => {
    const { api, page, settle } = await renderRoute('/expenses/abc');

    api.expectOne(url).flush({ detail: 'Expense not found' }, { status, statusText: 'Error' });
    await settle();

    expect(page().textContent).toContain('Expense not found.');
    expect(page().querySelector('a[href="/expenses"]')).not.toBeNull();
    expect(page().querySelector('form')).toBeNull();
    api.expectNone('/api/v1/categories');
  });

  it('shows why the Expense could not be loaded', async () => {
    const { api, page, settle } = await renderRoute('/expenses/abc');

    api.expectOne(url).error(new ProgressEvent('error'));
    await settle();

    expect(page().querySelector('[role="alert"]')!.textContent).toContain("can't be reached");
  });
});

describe('saving an Expense', () => {
  it('sends only the changed fields, then shows what the API saved', async () => {
    const { api, page, settle } = await openExpense({ tags: [{ id: 'trip', name: 'Trip' }] });

    enter(page(), 'Amount', '13.00');
    enter(page(), 'Currency', 'eur');
    enter(page(), 'Description', ' Taxi ');
    pickTags(page(), 'trip', 'work');
    field(page(), 'Planned').click();
    await settle();
    submit(page());

    const request = await vi.waitFor(() => patch(api));
    expect(request.request.body).toEqual({
      amount: '13.00',
      currency: 'EUR',
      description: 'Taxi',
      tag_ids: ['trip', 'work'],
      is_planned: true,
    });
    request.flush(
      anExpense({
        id: 'abc',
        amount: '13.00',
        currency: 'EUR',
        description: 'Taxi',
        is_planned: true,
        tags: [
          { id: 'trip', name: 'Trip' },
          { id: 'work', name: 'Work' },
        ],
      }),
    );
    await settle();

    expect(field(page(), 'Currency').value).toBe('EUR');
    expect(page().textContent).toContain('Saved.');

    // The next save is compared with what is saved now, not with what was first loaded.
    enter(page(), 'Date', '2026-11-30');
    await settle();
    expect(page().textContent).not.toContain('Saved.');
    await settle();
    submit(page());
    expect((await vi.waitFor(() => patch(api))).request.body).toEqual({ date: '2026-11-30' });
  });

  it('clears the Category, description, source URL and Tags that were emptied', async () => {
    const { api, page, settle } = await openExpense({
      category_id: 'travel',
      description: 'Train',
      source_url: 'https://example.com/ticket',
      tags: [{ id: 'work', name: 'Work' }],
    });

    enter(page(), 'Category', '');
    enter(page(), 'Description', '');
    enter(page(), 'Source URL', '');
    pickTags(page());
    await settle();
    submit(page());

    expect((await vi.waitFor(() => patch(api))).request.body).toEqual({
      category_id: null,
      description: null,
      source_url: null,
      tag_ids: [],
    });
  });

  it('has nothing to save until a field differs from the Expense', async () => {
    const { api, page, settle } = await openExpense({
      tags: [
        { id: 'work', name: 'Work' },
        { id: 'trip', name: 'Trip' },
      ],
    });
    expect(save(page()).disabled).toBe(true);

    enter(page(), 'Amount', '1.00');
    await settle();
    expect(save(page()).disabled).toBe(false);

    enter(page(), 'Amount', '12.50');
    // The same Tags in the order the dropdown lists them.
    pickTags(page(), 'trip', 'work');
    await settle();
    expect(save(page()).disabled).toBe(true);
    api.expectNone(url);
  });

  it('requires an amount, currency and date the API would accept', async () => {
    const { api, page, settle } = await openExpense();

    enter(page(), 'Amount', '');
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

  it('shows a 422 on the form and keeps what was typed', async () => {
    const { api, page, settle } = await openExpense();

    enter(page(), 'Amount', '1.00');
    await settle();
    submit(page());
    (await vi.waitFor(() => patch(api))).flush(
      { detail: 'Unknown category_id', code: 'unprocessable_entity' },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await settle();

    expect(messages(page())).toEqual(['Unknown category_id']);
    expect(field(page(), 'Amount').value).toBe('1.00');
    expect(save(page()).disabled).toBe(false);

    enter(page(), 'Amount', '2.00');
    await settle();
    expect(messages(page())).toEqual([]);
  });

  it.each(FAILURES)('sends again on the next press after $name', async (failure) => {
    const { api, page, settle } = await openExpense();

    enter(page(), 'Amount', '1.00');
    await settle();
    submit(page());
    failure.fail(await vi.waitFor(() => patch(api)));
    await settle();
    expect(messages(page())).toEqual([failure.message]);

    submit(page());
    const retry = await vi.waitFor(() => patch(api));
    TestBed.tick();
    expect(messages(page())).toEqual([]);
    expect(retry.request.body).toEqual({ amount: '1.00' });
    retry.flush(anExpense({ id: 'abc', amount: '1.00' }));
    await vi.waitFor(() => expect(page().textContent).toContain('Saved.'));
  });

  it('locks the fields while the save is under way', async () => {
    const { api, page, settle } = await openExpense();

    enter(page(), 'Amount', '1.00');
    await settle();
    submit(page());
    const request = await vi.waitFor(() => patch(api));
    TestBed.tick();

    // Otherwise the answer would replace what was typed in the meantime.
    expect(page().querySelector('fieldset')!.disabled).toBe(true);
    request.flush(anExpense({ id: 'abc', amount: '1.00' }));
    await vi.waitFor(() => expect(page().querySelector('fieldset')!.disabled).toBe(false));
  });
});

describe('the source Receipt', () => {
  it('is linked from the Expense that came from it', async () => {
    const { page } = await openExpense({ receipt_id: 'r1' });

    expect(page().querySelector('a[href="/receipts/r1"]')).not.toBeNull();
  });

  it('is not linked for an Expense entered by hand', async () => {
    const { page } = await openExpense();

    expect(page().querySelector('a[href^="/receipts/"]')).toBeNull();
  });
});

describe('deleting an Expense', () => {
  const button = (page: HTMLElement, name: string) =>
    [...page.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
  const isDelete = { method: 'DELETE', url };

  /** Presses Delete and answers the prompt with yes. */
  async function askToDelete() {
    const rendered = await openExpense();
    button(rendered.page(), 'Delete').click();
    await rendered.settle();
    button(rendered.page(), 'Yes, delete').click();
    TestBed.tick();
    return { ...rendered, router: TestBed.inject(Router) };
  }

  it('asks in the page first', async () => {
    const { api, page, settle } = await openExpense();

    button(page(), 'Delete').click();
    await settle();
    expect(page().textContent).toContain('Delete this Expense?');
    api.expectNone(isDelete);

    button(page(), 'Cancel').click();
    await settle();
    api.expectNone(isDelete);
    expect(button(page(), 'Delete')).toBeDefined();
  });

  it('sends the DELETE and returns to the Expense list', async () => {
    const { api, page, router } = await askToDelete();
    expect(button(page(), 'Delete').disabled).toBe(true);

    api.expectOne(isDelete).flush(null, { status: 204, statusText: 'No Content' });

    await vi.waitFor(() => expect(router.url).toBe('/expenses'));
  });

  it('stays and says why when the DELETE fails', async () => {
    const { api, page, settle, router } = await askToDelete();

    api
      .expectOne(isDelete)
      .flush({ detail: 'Database is away' }, { status: 500, statusText: 'Error' });
    await settle();

    expect(page().querySelector('[role="alert"]')!.textContent).toContain('Database is away');
    expect(button(page(), 'Delete').disabled).toBe(false);
    expect(router.url).toBe('/expenses/abc');
  });

  it('does not pull the user back after they have left the page', async () => {
    const { api, router } = await askToDelete();
    const request = api.expectOne(isDelete);

    await router.navigateByUrl('/receipts');
    expect(request.cancelled).toBe(false);
    request.flush(null, { status: 204, statusText: 'No Content' });
    // Time for a navigation to happen, if one was started.
    await new Promise((resolve) => setTimeout(resolve));

    expect(router.url).toBe('/receipts');
  });
});
