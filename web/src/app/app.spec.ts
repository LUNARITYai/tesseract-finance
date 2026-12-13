import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { App } from './app';
import { appConfig } from './app.config';
import { expectReceiptList } from '../testing/receipt-requests';

async function openApp(url: string) {
  TestBed.configureTestingModule({
    providers: [...appConfig.providers, provideHttpClientTesting()],
  });
  const fixture = TestBed.createComponent(App);
  const router = TestBed.inject(Router);
  await router.navigateByUrl(url);
  TestBed.tick();
  return {
    router,
    api: TestBed.inject(HttpTestingController),
    page: fixture.nativeElement as HTMLElement,
    settle: () => fixture.whenStable(),
  };
}

describe('app shell', () => {
  it('redirects / to the Receipt list', async () => {
    const { router, api } = await openApp('/');

    expect(router.url).toBe('/receipts');
    expectReceiptList(api);
  });

  it('links to Receipts and Expenses from the nav bar, marking the current page', async () => {
    const { api, router, page, settle } = await openApp('/receipts');
    expectReceiptList(api).flush({ items: [], total: 0, limit: 20, offset: 0 });
    await settle();

    const link = (name: string) =>
      [...page.querySelectorAll<HTMLAnchorElement>('nav a')].find((a) => a.textContent === name)!;
    expect(link('Receipts').getAttribute('aria-current')).toBe('page');

    link('Expenses').click();
    await vi.waitFor(() => expect(router.url).toBe('/expenses'));
    TestBed.tick();
    // The page's own requests are not under test here, but settling waits for them.
    api.expectOne('/api/v1/categories').flush([]);
    api.expectOne('/api/v1/tags').flush([]);
    api
      .expectOne((request) => request.url === '/api/v1/expenses')
      .flush({ items: [], total: 0, limit: 20, offset: 0 });
    await settle();

    expect(router.url).toBe('/expenses');
    expect(page.querySelector('h1')?.textContent).toBe('Expenses');
    expect(link('Expenses').getAttribute('aria-current')).toBe('page');
    expect(link('Receipts').getAttribute('aria-current')).toBeNull();
  });
});
