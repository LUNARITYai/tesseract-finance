import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { aReceiptPage } from '../../testing/fixtures';
import { expectReceiptList } from '../../testing/receipt-requests';
import { renderRoute } from '../../testing/render-route';

const photo = new File(['bytes'], 'lidl.jpg', { type: 'image/jpeg' });

/** `/receipts` with its list already answered. */
async function openReceipts() {
  const rendered = await renderRoute('/receipts');
  expectReceiptList(rendered.api).flush(aReceiptPage([]));
  await rendered.settle();
  return rendered;
}

/** What the browser does when the user picks a file in the dialog. */
function pick(page: HTMLElement, file: File) {
  const input = page.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
}

function submit(page: HTMLElement) {
  page.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
}

describe('uploading a Receipt on /receipts', () => {
  afterEach(() => vi.restoreAllMocks());

  it('sends the photo as multipart `file` and opens the new Receipt', async () => {
    const { api, page, settle } = await openReceipts();

    pick(page(), photo);
    await settle();
    submit(page());

    const request = api.expectOne({ method: 'POST', url: '/api/v1/receipts' });
    const body = request.request.body as FormData;
    expect((body.get('file') as File).name).toBe('lidl.jpg');
    request.flush({ id: 'new-id', status: 'pending' }, { status: 202, statusText: 'Accepted' });

    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/receipts/new-id'));
  });

  it('offers PNG, JPEG and WebP in the file dialog', async () => {
    const { page } = await openReceipts();

    const input = page().querySelector<HTMLInputElement>('input[type="file"]')!;
    expect(input.accept.split(',')).toEqual(['image/png', 'image/jpeg', 'image/webp']);
  });

  it('previews a chosen WebP photo', async () => {
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:webp');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { page, settle } = await openReceipts();

    pick(page(), new File(['bytes'], 'lidl.webp', { type: 'image/webp' }));
    await settle();

    expect(page().querySelector('img')?.getAttribute('src')).toBe('blob:webp');
  });

  it('previews the chosen photo and lets go of it when another is chosen', async () => {
    const create = vi.spyOn(URL, 'createObjectURL');
    create.mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const { page, settle } = await openReceipts();
    const preview = () => page().querySelector('img')?.getAttribute('src');
    expect(preview()).toBeUndefined();

    pick(page(), photo);
    await settle();
    expect(preview()).toBe('blob:first');
    expect(create).toHaveBeenLastCalledWith(photo);

    pick(page(), new File(['other'], 'zabka.png', { type: 'image/png' }));
    await settle();
    expect(preview()).toBe('blob:second');
    expect(revoke).toHaveBeenCalledWith('blob:first');
  });

  it.each([
    [413, 'request_entity_too_large', 'The file is larger than 10 MB'],
    [415, 'unsupported_media_type', 'Only PNG, JPEG and WebP images are accepted'],
  ])('shows why a %i upload was rejected and stays on the page', async (status, code, detail) => {
    const { api, page, settle } = await openReceipts();
    const alert = () => page().querySelector('[role="alert"]')?.textContent?.trim();
    pick(page(), photo);
    await settle();

    submit(page());
    api
      .expectOne({ method: 'POST', url: '/api/v1/receipts' })
      .flush({ detail, code }, { status, statusText: 'Rejected' });
    await settle();

    expect(alert()).toBe(detail);
    expect(TestBed.inject(Router).url).toBe('/receipts');

    pick(page(), new File(['other'], 'zabka.png', { type: 'image/png' }));
    await settle();
    expect(alert()).toBeUndefined();
  });

  it('cannot send the same photo twice while the first upload is running', async () => {
    const { api, page, settle } = await openReceipts();
    pick(page(), photo);
    await settle();

    submit(page());
    TestBed.tick();
    submit(page());

    api.expectOne({ method: 'POST', url: '/api/v1/receipts' });
  });

  it('is abandoned, without pulling the user back, when they leave the page', async () => {
    const { api, page, settle } = await openReceipts();
    pick(page(), photo);
    await settle();
    submit(page());
    const request = api.expectOne({ method: 'POST', url: '/api/v1/receipts' });

    await TestBed.inject(Router).navigateByUrl('/expenses');

    expect(request.cancelled).toBe(true);
  });
});
