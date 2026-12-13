import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { Receipt } from '../api/models';
import { aReading, aReceipt } from '../../testing/fixtures';
import { answerLookup } from '../../testing/lookup-requests';
import { renderRoute } from '../../testing/render-route';

/** `/receipts/abc` once the API has answered with `receipt`. */
async function openReceipt(receipt: Partial<Receipt>) {
  const rendered = await renderRoute('/receipts/abc');
  rendered.api.expectOne('/api/v1/receipts/abc').flush(aReceipt({ id: 'abc', ...receipt }));
  // A read Receipt shows the Confirm form, which asks for Categories and Tags.
  await vi.waitFor(() => answerLookup(rendered.api));
  await rendered.settle();
  return rendered;
}

/** The page's description lists as `{ term: description }`. */
function facts(page: HTMLElement) {
  return Object.fromEntries(
    [...page.querySelectorAll('dt')].map((term) => [
      term.textContent!.trim(),
      term.nextElementSibling!.textContent!.trim(),
    ]),
  );
}

describe('/receipts/:id of a done Receipt', () => {
  it('shows the status, the raw text, the Extraction and how it was read', async () => {
    const { page } = await openReceipt({
      status: 'done',
      raw_text: 'LIDL\nSUMA PLN 42,50',
      ocr_metadata: aReading(),
    });

    expect(facts(page())).toEqual({
      Status: 'done',
      Amount: '42.50',
      Currency: 'PLN',
      Date: '2026-12-11',
      'Mean word confidence': '87.4',
      Engine: 'tesseract',
      Version: '5.5.0',
      Languages: 'pol+eng',
    });
    expect(page().querySelector('pre')?.textContent).toBe('LIDL\nSUMA PLN 42,50');
    expect(page().querySelector('mark')).toBeNull();
  });

  it('marks each field that was not read', async () => {
    const { page } = await openReceipt({
      status: 'done',
      raw_text: '',
      ocr_metadata: aReading({
        mean_word_confidence: null,
        extraction: { amount: null, currency: null, date: null },
      }),
    });

    const marked = [...page().querySelectorAll('mark')].map((mark) => mark.textContent);
    expect(marked).toEqual(['not read', 'not read', 'not read']);
    expect(facts(page())['Mean word confidence']).toBe('no words found');
    expect(page().textContent).toContain('No text was read.');
  });
});

describe('/receipts/:id of a failed Receipt', () => {
  it('shows why reading failed', async () => {
    const { page } = await openReceipt({
      status: 'failed',
      error: 'The image could not be decoded',
    });

    expect(facts(page())).toEqual({ Status: 'failed', Error: 'The image could not be decoded' });
  });
});

describe('/receipts/:id while the Receipt is being read', () => {
  const url = '/api/v1/receipts/abc';

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function open() {
    const rendered = await renderRoute('/receipts/abc');
    /** Answers the pending request and lets the page render. */
    async function answer(receipt: Partial<Receipt>) {
      rendered.api.expectOne(url).flush(aReceipt({ id: 'abc', ...receipt }));
      await vi.advanceTimersByTimeAsync(0);
    }
    /** Answers the pending request with a failure. */
    async function fail(status: number, detail: string) {
      rendered.api.expectOne(url).flush({ detail }, { status, statusText: 'Failed' });
      await vi.advanceTimersByTimeAsync(0);
    }
    /** Lets time pass. `tick` then runs the effect that sends a due request. */
    async function wait(ms: number) {
      await vi.advanceTimersByTimeAsync(ms);
      TestBed.tick();
    }
    return { ...rendered, answer, fail, wait };
  }

  it('fetches it every 2 s until it is done', async () => {
    const { api, page, answer, wait } = await open();

    await answer({ status: 'pending' });
    expect(facts(page())['Status']).toBe('pending');
    await wait(1999);
    api.expectNone(url);
    await wait(1);

    await answer({ status: 'processing' });
    expect(facts(page())['Status']).toBe('processing');
    await wait(2000);

    await answer({ status: 'done', raw_text: 'SUMA 42,50', ocr_metadata: aReading() });
    expect(facts(page())['Status']).toBe('done');
    expect(facts(page())['Amount']).toBe('42.50');
    await wait(10_000);
    api.expectNone(url);
  });

  it('stops when reading fails', async () => {
    const { api, page, answer, wait } = await open();

    await answer({ status: 'processing' });
    await wait(2000);
    await answer({ status: 'failed', error: 'The image could not be decoded' });

    expect(facts(page())['Error']).toBe('The image could not be decoded');
    await wait(10_000);
    api.expectNone(url);
  });

  it('keeps showing the Receipt and asks again after a failed fetch', async () => {
    const { page, answer, fail, wait } = await open();
    const alert = () => page().querySelector('[role="alert"]')?.textContent?.trim();

    await answer({ status: 'processing' });
    await wait(2000);
    await fail(500, 'Database is away');

    expect(alert()).toBe('Database is away');
    expect(facts(page())['Status']).toBe('processing');

    await wait(2000);
    await answer({ status: 'done' });
    expect(alert()).toBeUndefined();
    expect(facts(page())['Status']).toBe('done');
  });

  it('gives up once the Receipt no longer exists', async () => {
    const { api, page, answer, fail, wait } = await open();

    await answer({ status: 'pending' });
    await wait(2000);
    await fail(404, 'Receipt not found');

    expect(page().textContent).toContain('Receipt not found');
    expect(facts(page())).toEqual({});
    await wait(10_000);
    api.expectNone(url);
  });

  it('stops when the user leaves the page', async () => {
    const { api, answer, wait } = await open();
    await answer({ status: 'pending' });

    await TestBed.inject(Router).navigateByUrl('/expenses');

    await wait(10_000);
    api.expectNone(url);
  });
});

describe('the photo on /receipts/:id', () => {
  const photo = (page: HTMLElement) => page.querySelector('img');

  async function open(receipt: Partial<Receipt>) {
    const rendered = await renderRoute('/receipts/abc');
    const answered = aReceipt({ id: 'abc', ...receipt });
    rendered.api.expectOne('/api/v1/receipts/abc').flush(answered);
    // Only a Receipt that can be Confirmed has the form, which asks for Categories and Tags.
    const read = answered.status === 'done' || answered.status === 'failed';
    if (read && !answered.expense_id) await vi.waitFor(() => answerLookup(rendered.api));
    await rendered.settle();
    return rendered;
  }

  it.each<[string, Partial<Receipt>]>([
    ['pending', { status: 'pending' }],
    ['processing', { status: 'processing' }],
    ['done', { status: 'done' }],
    ['failed', { status: 'failed' }],
    ['confirmed', { status: 'done', confirmed: true, expense_id: 'e1' }],
  ])('is shown for a %s Receipt, linked to full size', async (_, receipt) => {
    const { page } = await open(receipt);

    expect(photo(page())?.getAttribute('src')).toBe('/api/v1/receipts/abc/image');
    expect(photo(page())?.getAttribute('alt')).toBe('Receipt photo');
    const link = photo(page())?.closest('a');
    expect(link?.getAttribute('href')).toBe('/api/v1/receipts/abc/image');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(page().textContent).not.toContain('not available');
  });

  it('is replaced by a message when it cannot be loaded', async () => {
    const { page, settle } = await open({ status: 'pending' });

    photo(page())!.dispatchEvent(new Event('error'));
    await settle();

    expect(photo(page())).toBeNull();
    expect(page().textContent).toContain('The photo is not available.');
  });

  it('starts over on another Receipt', async () => {
    const { api, page, settle } = await open({ status: 'pending' });
    photo(page())!.dispatchEvent(new Event('error'));
    await settle();

    await TestBed.inject(Router).navigateByUrl('/receipts/def');
    TestBed.tick();
    expect(photo(page())).toBeNull();
    expect(page().textContent).not.toContain('not available');
    api.expectOne('/api/v1/receipts/def').flush(aReceipt({ id: 'def', status: 'pending' }));
    await settle();

    expect(photo(page())?.getAttribute('src')).toBe('/api/v1/receipts/def/image');
    expect(page().textContent).not.toContain('not available');
  });
});
