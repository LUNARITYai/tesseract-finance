import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { Receipt, ReceiptPage, ReceiptStatus } from '../api/models';
import { aReceipt, aReceiptPage } from '../../testing/fixtures';
import { expectReceiptList, isReceiptList } from '../../testing/receipt-requests';
import { renderRoute } from '../../testing/render-route';

describe('/receipts', () => {
  it('lists Receipts in the order the API sends them, each linking to its page', async () => {
    const { api, page, settle } = await renderRoute('/receipts');

    const request = expectReceiptList(api);
    request.flush(
      aReceiptPage([
        aReceipt({ id: 'newer', status: 'pending', created_at: '2026-12-12T10:00:00Z' }),
        aReceipt({
          id: 'older',
          status: 'done',
          confirmed: true,
          created_at: '2026-12-10T10:00:00Z',
        }),
      ]),
    );
    await settle();

    const rows = [...page().querySelectorAll('tbody tr')].map((row) =>
      [...row.querySelectorAll('td')].slice(0, 3).map((cell) => cell.textContent?.trim()),
    );
    expect(rows).toEqual([
      [expect.stringContaining('2026-12-12'), 'pending', 'no'],
      [expect.stringContaining('2026-12-10'), 'done', 'yes'],
    ]);
    const links = [...page().querySelectorAll('tbody a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(['/receipts/newer', '/receipts/older']);
  });
});

describe('/receipts with no Receipts', () => {
  it('says so instead of showing an empty table', async () => {
    const { api, page, settle } = await renderRoute('/receipts');
    expectReceiptList(api).flush(aReceiptPage([]));
    await settle();

    expect(page().textContent).toContain('No Receipts yet.');
    expect(page().querySelector('table')).toBeNull();
  });
});

describe('/receipts when the request fails', () => {
  const unreachable = "The API can't be reached. Start it on localhost:8000 and try again.";

  async function failWith(body: string | object | null, status: number, statusText: string) {
    const { api, page, settle } = await renderRoute('/receipts');
    expectReceiptList(api).flush(body, { status, statusText });
    await settle();
    return page().querySelector('[role="alert"]')?.textContent?.trim();
  }

  it("shows the API's detail", async () => {
    const body = { detail: 'Receipt not found', code: 'not_found' };

    expect(await failWith(body, 404, 'Not Found')).toBe('Receipt not found');
  });

  it('shows each field of a validation error', async () => {
    const body = {
      detail: [
        { type: 'less_than_equal', loc: ['query', 'limit'], msg: 'Input should be at most 100' },
        { type: 'value_error', loc: ['body'], msg: 'Value error, amount cannot be null' },
      ],
    };

    expect(await failWith(body, 422, 'Unprocessable Content')).toBe(
      'limit: Input should be at most 100; Value error, amount cannot be null',
    );
  });

  it('shows the status when the body has no detail', async () => {
    expect(await failWith('Internal Server Error', 500, 'Internal Server Error')).toBe(
      'The request failed with status 500.',
    );
  });

  it.each([
    [502, 'Bad Gateway'],
    [504, 'Gateway Timeout'],
  ])("says the API can't be reached when the dev proxy answers %i", async (status, statusText) => {
    expect(await failWith('', status, statusText)).toBe(unreachable);
  });

  it("says the API can't be reached when the connection fails", async () => {
    const { api, page, settle } = await renderRoute('/receipts');
    expectReceiptList(api).error(new ProgressEvent('error'));
    await settle();

    expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe(unreachable);
  });
});

describe('/receipts filters', () => {
  async function openList() {
    const route = await renderRoute('/receipts');
    const first = expectReceiptList(route.api);
    first.flush(aReceiptPage([aReceipt()]));
    await route.settle();

    const choose = async (label: string, value: string) => {
      const select = [...route.page().querySelectorAll('label')]
        .find((l) => l.textContent?.trim().startsWith(label))!
        .querySelector('select')!;
      select.value = value;
      select.dispatchEvent(new Event('input'));
      TestBed.tick();
    };
    return { ...route, first, choose };
  }

  it('asks for any status and confirmed state at first', async () => {
    const { first } = await openList();

    expect(first.request.urlWithParams).toBe('/api/v1/receipts?limit=20&offset=0');
  });

  it('sends the chosen status and confirmed state as query parameters', async () => {
    const { api, choose } = await openList();

    await choose('Status', 'failed');
    expect(expectReceiptList(api).request.params.get('status')).toBe('failed');

    await choose('Confirmed', 'false');
    const { params } = expectReceiptList(api).request;
    expect(params.get('status')).toBe('failed');
    expect(params.get('confirmed')).toBe('false');
  });

  it('offers every status and leaves "any" out of the query', async () => {
    const { api, page, choose } = await openList();
    const options = [...page().querySelectorAll('select')].map((select) =>
      [...select.options].map((option) => option.textContent?.trim()),
    );
    expect(options).toEqual([
      ['any', 'pending', 'processing', 'done', 'failed'],
      ['any', 'yes', 'no'],
    ]);

    await choose('Status', 'done');
    expectReceiptList(api);
    await choose('Status', '');

    expect(expectReceiptList(api).request.params.has('status')).toBe(false);
  });

  it('says nothing matches, rather than that there are no Receipts', async () => {
    const { api, page, settle, choose } = await openList();

    await choose('Status', 'failed');
    expectReceiptList(api).flush(aReceiptPage([]));
    await settle();

    expect(page().textContent).toContain('No Receipts match these filters.');
  });
});

describe('/receipts pagination', () => {
  /** A page of `count` Receipts out of `total`, as the API would answer. */
  function pageOf(count: number, total: number, offset: number): ReceiptPage {
    const items = Array.from({ length: count }, (_, i) => aReceipt({ id: `r${offset + i}` }));
    return { items, total, limit: 20, offset };
  }

  async function openList(total: number) {
    const route = await renderRoute('/receipts');
    expectReceiptList(route.api).flush(pageOf(Math.min(total, 20), total, 0));
    await route.settle();

    const button = (name: string) =>
      [...route.page().querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
    const shown = () => route.page().querySelector('nav')?.textContent;
    const answer = async (page: ReceiptPage) => {
      const request = expectReceiptList(route.api);
      request.flush(page);
      await route.settle();
      return request.request.params;
    };
    return { ...route, button, shown, answer };
  }

  it('pages forwards and back, showing the total', async () => {
    const { button, shown, answer } = await openList(45);
    expect(shown()).toContain('1–20 of 45');
    expect(button('Previous').disabled).toBe(true);

    button('Next').click();
    TestBed.tick();
    expect((await answer(pageOf(20, 45, 20))).get('offset')).toBe('20');
    expect(shown()).toContain('21–40 of 45');

    button('Next').click();
    TestBed.tick();
    expect((await answer(pageOf(5, 45, 40))).get('offset')).toBe('40');
    expect(shown()).toContain('41–45 of 45');
    expect(button('Next').disabled).toBe(true);

    button('Previous').click();
    TestBed.tick();
    expect((await answer(pageOf(20, 45, 20))).get('offset')).toBe('20');
  });

  it('goes back to the first page when a filter changes', async () => {
    const { api, page, button, answer } = await openList(45);
    button('Next').click();
    TestBed.tick();
    await answer(pageOf(20, 45, 20));

    const status = page().querySelector('select')!;
    status.value = 'done';
    status.dispatchEvent(new Event('input'));
    TestBed.tick();

    expect(expectReceiptList(api).request.params.get('offset')).toBe('0');
  });

  it('steps back to the last page when the current one has become empty', async () => {
    const { api, button, answer } = await openList(45);
    button('Next').click();
    TestBed.tick();
    // Meanwhile all but 12 Receipts were deleted elsewhere.
    expectReceiptList(api).flush(pageOf(0, 12, 20));
    // Not settle(): the page asks again at once, so it is not stable until that is answered.
    await new Promise((resolve) => setTimeout(resolve));
    TestBed.tick();

    expect((await answer(pageOf(12, 12, 0))).get('offset')).toBe('0');
  });
});

describe('/receipts with unfinished rows', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  async function openList(...statuses: ReceiptStatus[]) {
    const route = await renderRoute('/receipts');
    /** Lets `ms` pass, then runs what became due, including a resource sending its request. */
    const wait = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      TestBed.tick();
    };
    const answer = async (...statuses: ReceiptStatus[]) => {
      const rows = statuses.map((status, i) => aReceipt({ id: `r${i}`, status }));
      expectReceiptList(route.api).flush(aReceiptPage(rows));
      await wait(0);
    };
    await answer(...statuses);
    const shown = () =>
      [...route.page().querySelectorAll('tbody tr td:nth-child(2)')].map((cell) =>
        cell.textContent?.trim(),
      );
    return { ...route, wait, answer, shown };
  }

  it('fetches the list every 2 s until no row is pending or processing', async () => {
    const { api, page, wait, answer, shown } = await openList('pending', 'done');

    await wait(1999);
    api.expectNone(isReceiptList);
    await wait(1);
    // The rows stay up, without a loading indicator, while the refetch is in flight.
    expect(shown()).toEqual(['pending', 'done']);
    expect(page().querySelector('[aria-busy="true"]')).toBeNull();

    await answer('processing', 'done');
    expect(shown()).toEqual(['processing', 'done']);
    await wait(2000);
    await answer('failed', 'done');

    await wait(10_000);
    api.expectNone(isReceiptList);
  });

  it('keeps the list and keeps trying after a failed poll', async () => {
    const { api, page, wait, answer, shown } = await openList('processing', 'done');
    const alert = () => page().querySelector('[role="alert"]')?.textContent?.trim();

    await wait(2000);
    expectReceiptList(api).flush('', { status: 502, statusText: 'Bad Gateway' });
    await wait(0);
    expect(shown()).toEqual(['processing', 'done']);
    expect(page().querySelector('nav')?.textContent).toContain('of 2');
    expect(alert()).toContain("The API can't be reached.");

    await wait(2000);
    // The retry is as quiet as any other poll.
    expect(page().querySelector('[aria-busy="true"]')).toBeNull();
    expectReceiptList(api).flush('', { status: 502, statusText: 'Bad Gateway' });
    await wait(2000);
    await answer('done', 'done');

    expect(shown()).toEqual(['done', 'done']);
    expect(alert()).toBeUndefined();
  });

  it('does not poll a list with only finished rows', async () => {
    const { api, wait } = await openList('done', 'failed');

    await wait(10_000);

    api.expectNone(isReceiptList);
  });

  it('stops when the page is left', async () => {
    const { api, wait } = await openList('processing');

    await TestBed.inject(Router).navigateByUrl('/expenses');
    await wait(10_000);

    api.expectNone(isReceiptList);
  });
});

describe('/receipts delete', () => {
  afterEach(() => vi.useRealTimers());

  const kept = aReceipt({ id: 'kept', status: 'done' });
  const doomed = aReceipt({ id: 'doomed', status: 'failed' });

  async function openList(...given: Receipt[]) {
    const items = given.length ? given : [doomed, kept];
    vi.useFakeTimers();
    const route = await renderRoute('/receipts');
    const wait = async (ms = 0) => {
      await vi.advanceTimersByTimeAsync(ms);
      TestBed.tick();
    };
    expectReceiptList(route.api).flush(aReceiptPage(items));
    await wait();

    const rows = () => [...route.page().querySelectorAll<HTMLElement>('tbody tr')];
    const press = async (name: string, row = 0) => {
      [...rows()[row].querySelectorAll('button')]
        .find((b) => b.textContent?.trim() === name)!
        .click();
      await wait();
    };
    const ids = () => rows().map((row) => row.querySelector('a')!.getAttribute('href'));
    return { ...route, wait, rows, press, ids };
  }

  const isDelete = (request: { method: string }) => request.method === 'DELETE';

  it('asks in the page first, and sends nothing when cancelled', async () => {
    const asked = vi.spyOn(window, 'confirm');
    const { api, rows, press } = await openList();

    await press('Delete');
    expect(rows()[0].textContent).toContain('Delete this Receipt?');
    api.expectNone(isDelete);

    await press('Cancel');
    expect(rows()[0].textContent).not.toContain('Delete this Receipt?');
    api.expectNone(isDelete);
    expect(asked).not.toHaveBeenCalled();
  });

  it('sends DELETE once confirmed, then refreshes the list', async () => {
    const { api, wait, rows, press, ids } = await openList();

    await press('Delete');
    await press('Yes, delete');
    const request = api.expectOne(isDelete);
    expect(request.request.url).toBe('/api/v1/receipts/doomed');
    // No second DELETE while the first is on its way.
    expect(rows()[0].querySelector('button')!.disabled).toBe(true);
    api.expectNone(isReceiptList);

    request.flush(null, { status: 204, statusText: 'No Content' });
    await wait();
    expectReceiptList(api).flush(aReceiptPage([kept]));
    await wait();

    expect(ids()).toEqual(['/receipts/kept']);
  });

  it("shows why a delete failed and keeps the row's button usable", async () => {
    const { api, wait, page, rows, press } = await openList();

    await press('Delete');
    await press('Yes, delete');
    api
      .expectOne(isDelete)
      .flush(
        { detail: 'Receipt not found', code: 'not_found' },
        { status: 404, statusText: 'Not Found' },
      );
    await wait();

    expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe('Receipt not found');
    expect(rows()[0].querySelector('button')!.disabled).toBe(false);
  });

  it('keeps the question open while the list polls', async () => {
    const unfinished = aReceipt({ id: 'busy', status: 'processing' });
    const { api, wait, rows, press } = await openList(unfinished);

    await press('Delete');
    await wait(2000);
    expectReceiptList(api).flush(aReceiptPage([unfinished]));
    await wait();

    expect(rows()[0].textContent).toContain('Delete this Receipt?');
  });

  it('does not let a poll sent before the delete bring the row back', async () => {
    const unfinished = aReceipt({ id: 'busy', status: 'processing' });
    const { api, wait, press, ids } = await openList(doomed, unfinished);

    await wait(2000);
    const poll = expectReceiptList(api);
    await press('Delete');
    await press('Yes, delete');
    api.expectOne(isDelete).flush(null, { status: 204, statusText: 'No Content' });
    await wait();

    expect(poll.cancelled).toBe(true);
    expectReceiptList(api).flush(aReceiptPage([unfinished]));
    await wait();
    expect(ids()).toEqual(['/receipts/busy']);
  });

  it('refreshes a list that was still loading when the delete answered', async () => {
    const { api, wait, page, press, ids } = await openList();

    await press('Delete');
    await press('Yes, delete');
    const status = page().querySelector('select')!;
    status.value = 'failed';
    status.dispatchEvent(new Event('input'));
    await wait();
    // Sent before the delete was done, so it may still list the deleted Receipt.
    const stale = expectReceiptList(api);
    api.expectOne(isDelete).flush(null, { status: 204, statusText: 'No Content' });
    await wait();

    expect(stale.cancelled).toBe(true);
    const fresh = expectReceiptList(api);
    expect(fresh.request.params.get('status')).toBe('failed');
    fresh.flush(aReceiptPage([kept]));
    await wait();
    expect(ids()).toEqual(['/receipts/kept']);
  });
});
