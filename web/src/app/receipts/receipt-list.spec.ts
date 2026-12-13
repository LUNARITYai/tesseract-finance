import { aReceipt, aReceiptPage } from '../../testing/fixtures';
import { renderRoute } from '../../testing/render-route';

describe('/receipts', () => {
  it('lists Receipts in the order the API sends them, each linking to its page', async () => {
    const { api, page, settle } = await renderRoute('/receipts');

    const request = api.expectOne('/api/v1/receipts');
    expect(request.request.method).toBe('GET');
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
      [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim()),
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
    api.expectOne('/api/v1/receipts').flush(aReceiptPage([]));
    await settle();

    expect(page().textContent).toContain('No Receipts yet.');
    expect(page().querySelector('table')).toBeNull();
  });
});

describe('/receipts when the request fails', () => {
  const unreachable = "The API can't be reached. Start it on localhost:8000 and try again.";

  async function failWith(body: string | object | null, status: number, statusText: string) {
    const { api, page, settle } = await renderRoute('/receipts');
    api.expectOne('/api/v1/receipts').flush(body, { status, statusText });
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
    api.expectOne('/api/v1/receipts').error(new ProgressEvent('error'));
    await settle();

    expect(page().querySelector('[role="alert"]')?.textContent?.trim()).toBe(unreachable);
  });
});

describe('/receipts/:id', () => {
  it('shows a placeholder naming the Receipt', async () => {
    const { page, settle } = await renderRoute('/receipts/abc');
    await settle();

    expect(page().textContent).toContain('abc');
  });
});
