import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { Receipt } from '../api/models';
import { FAILURES } from '../../testing/failures';
import { aReading, aReceipt, anExpense } from '../../testing/fixtures';
import { enter, field, messages, pickTags, submit } from '../../testing/form-controls';
import { answerLookup } from '../../testing/lookup-requests';
import { renderRoute } from '../../testing/render-route';

/** `/receipts/abc` of a read, unconfirmed Receipt, with the Confirm form ready. */
async function openForm(receipt: Partial<Receipt> = {}) {
  const rendered = await renderRoute('/receipts/abc');
  rendered.api
    .expectOne('/api/v1/receipts/abc')
    .flush(aReceipt({ id: 'abc', ocr_metadata: aReading(), ...receipt }));
  // The form's requests are sent once the Receipt is on the page.
  await vi.waitFor(() => answerLookup(rendered.api));
  await rendered.settle();
  return rendered;
}

const confirmUrl = '/api/v1/receipts/abc/confirm';

/** The body of the Confirm request the page is waiting on. */
function sent(api: HttpTestingController) {
  return api.expectOne({ method: 'POST', url: confirmUrl });
}

const expenseLink = (page: HTMLElement) =>
  page.querySelector('a[href^="/expenses/"]')?.getAttribute('href');

function optionsOf(page: HTMLElement, label: string) {
  return [...field<HTMLSelectElement>(page, label).options].map((o) => o.textContent!.trim());
}

describe('the Confirm form on /receipts/:id', () => {
  it('is pre-filled with the Extraction and offers Categories and Tags', async () => {
    const { page } = await openForm({
      ocr_metadata: aReading({
        extraction: { amount: '42.50', currency: 'EUR', date: '2026-12-11' },
      }),
    });

    expect(field(page(), 'Amount').value).toBe('42.50');
    expect(field(page(), 'Date').value).toBe('2026-12-11');
    expect(field(page(), 'Currency').value).toBe('EUR');
    expect(field(page(), 'Description').value).toBe('');
    expect(optionsOf(page(), 'Category')).toEqual(['None', 'Groceries', 'Travel']);
    expect(optionsOf(page(), 'Tags')).toEqual(['Trip', 'Work']);
  });
});

describe('which Receipts offer the Confirm form', () => {
  it.each(['pending', 'processing'] as const)('a %s Receipt has none', async (status) => {
    const { api, page } = await renderRoute('/receipts/abc');
    api.expectOne('/api/v1/receipts/abc').flush(aReceipt({ id: 'abc', status }));

    await vi.waitFor(() => expect(page().textContent).toContain(status));
    expect(page().querySelector('form')).toBeNull();
    api.expectNone('/api/v1/categories');
  });

  it('a confirmed Receipt links to its Expense instead', async () => {
    const { api, page, settle } = await renderRoute('/receipts/abc');
    api
      .expectOne('/api/v1/receipts/abc')
      .flush(aReceipt({ id: 'abc', confirmed: true, expense_id: 'e1' }));
    await settle();

    expect(page().querySelector('form')).toBeNull();
    expect(expenseLink(page())).toBe('/expenses/e1');
  });
});

describe('confirming a Receipt', () => {
  it('sends nothing the Extraction already has, then links to the new Expense', async () => {
    const { api, page, settle } = await openForm();

    submit(page());

    const request = await vi.waitFor(() => sent(api));
    expect(request.request.body).toEqual({});
    request.flush(anExpense({ id: 'e1', receipt_id: 'abc' }), {
      status: 201,
      statusText: 'Created',
    });
    await settle();

    expect(page().querySelector('form')).toBeNull();
    expect(expenseLink(page())).toBe('/expenses/e1');
  });

  it('sends the corrected fields and the Category, Tags and description', async () => {
    const { api, page } = await openForm();

    enter(page(), 'Amount', '43.00');
    enter(page(), 'Date', '2026-12-10');
    enter(page(), 'Currency', 'eur');
    enter(page(), 'Category', 'travel');
    pickTags(page(), 'trip', 'work');
    enter(page(), 'Description', 'Taxi');
    submit(page());

    const request = await vi.waitFor(() => sent(api));
    expect(request.request.body).toEqual({
      amount: '43.00',
      date: '2026-12-10',
      currency: 'EUR',
      category_id: 'travel',
      tag_ids: ['trip', 'work'],
      description: 'Taxi',
    });
  });

  it('sends the values typed for a failed Receipt, with the default currency', async () => {
    const { api, page } = await openForm({ status: 'failed', ocr_metadata: null });
    expect(field(page(), 'Currency').value).toBe('PLN');

    enter(page(), 'Amount', '7.5');
    enter(page(), 'Date', '2026-12-09');
    submit(page());

    const request = await vi.waitFor(() => sent(api));
    expect(request.request.body).toEqual({ amount: '7.5', date: '2026-12-09', currency: 'PLN' });
  });
});

describe('a Confirm that is under way', () => {
  it('locks the fields', async () => {
    const { api, page } = await openForm();

    submit(page());
    await vi.waitFor(() => sent(api));
    TestBed.tick();

    // Otherwise what is typed now would look sent, and be lost.
    expect(page().querySelector('fieldset')?.disabled).toBe(true);
  });
});

describe('a Confirm form that cannot be sent', () => {
  const blank = { status: 'failed', ocr_metadata: null } as const;

  it('requires the amount and date the Extraction lacks, and a currency', async () => {
    const { api, page, settle } = await openForm(blank);
    expect(messages(page())).toEqual([]);

    enter(page(), 'Currency', '');
    submit(page());
    await settle();

    expect(messages(page())).toEqual([
      'Amount is required',
      'Currency is required',
      'Date is required',
    ]);
    api.expectNone(confirmUrl);
  });

  it('leaves a blanked field to the Extraction that has it', async () => {
    const { api, page } = await openForm();

    enter(page(), 'Amount', '');
    enter(page(), 'Date', '');
    enter(page(), 'Currency', '');
    submit(page());

    const request = await vi.waitFor(() => sent(api));
    expect(request.request.body).toEqual({});
  });

  it.each(['0', '0.00', '-5', '12,50', '1.234', '12345678901', 'ten'])(
    'rejects the amount %s',
    async (amount) => {
      const { api, page, settle } = await openForm();

      enter(page(), 'Amount', amount);
      submit(page());
      await settle();

      expect(messages(page())).toEqual([
        'Amount is a number above 0 with at most two decimals, such as 12.50',
      ]);
      api.expectNone(confirmUrl);
    },
  );

  it('rejects a currency that is not three letters and a description over 500', async () => {
    const { api, page, settle } = await openForm();

    enter(page(), 'Currency', 'zł');
    enter(page(), 'Description', 'x'.repeat(501));
    submit(page());
    await settle();

    expect(messages(page())).toEqual([
      'Currency is three letters',
      'Description is at most 500 characters',
    ]);
    api.expectNone(confirmUrl);
  });
});

describe('a Confirm the API rejects', () => {
  it('shows the 422 on the form and lets the user try again', async () => {
    const { api, page, settle } = await openForm();

    submit(page());
    (await vi.waitFor(() => sent(api))).flush(
      { detail: [{ type: 'value_error', loc: ['body', 'amount'], msg: 'Value error, too big' }] },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await settle();

    expect(messages(page())).toEqual(['amount: Value error, too big']);
    expect(expenseLink(page())).toBeUndefined();

    enter(page(), 'Amount', '1.00');
    await settle();
    expect(messages(page())).toEqual([]);
    submit(page());
    await vi.waitFor(() => sent(api));
  });

  it.each(FAILURES)('sends again on the next press after $name', async (failure) => {
    const { api, page, settle } = await openForm();

    submit(page());
    failure.fail(await vi.waitFor(() => sent(api)));
    await settle();
    expect(messages(page())).toEqual([failure.message]);

    submit(page());
    const retry = await vi.waitFor(() => sent(api));
    TestBed.tick();
    expect(messages(page())).toEqual([]);
    retry.flush(anExpense({ id: 'e1', receipt_id: 'abc' }), {
      status: 201,
      statusText: 'Created',
    });
    await vi.waitFor(() => expect(expenseLink(page())).toBe('/expenses/e1'));
    expect(page().querySelector('form')).toBeNull();
  });

  it('links to the Expense when the Receipt turns out to be confirmed already', async () => {
    const { api, page, settle } = await openForm();

    submit(page());
    (await vi.waitFor(() => sent(api))).flush(
      { detail: 'Receipt is already confirmed', code: 'conflict' },
      { status: 409, statusText: 'Conflict' },
    );
    const refetch = await vi.waitFor(() => api.expectOne('/api/v1/receipts/abc'));
    refetch.flush(aReceipt({ id: 'abc', confirmed: true, expense_id: 'elsewhere' }));
    await settle();

    expect(page().querySelector('form')).toBeNull();
    expect(expenseLink(page())).toBe('/expenses/elsewhere');
  });
});

describe('leaving the page while confirming', () => {
  it('drops the request without an error', async () => {
    const { api, page } = await openForm();
    submit(page());
    const request = await vi.waitFor(() => sent(api));

    await TestBed.inject(Router).navigateByUrl('/expenses/e1');

    expect(request.cancelled).toBe(true);
  });
});
