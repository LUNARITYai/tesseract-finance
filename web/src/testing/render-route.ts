import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';

import { appConfig } from '../app/app.config';

/**
 * Opens `url` in the real app, with `HttpTestingController` standing in for the API.
 *
 * Requests made by the page are pending when this resolves: answer them with `api`, then
 * `await settle()` before reading `page()`.
 */
export async function renderRoute(url: string) {
  TestBed.configureTestingModule({
    providers: [...appConfig.providers, provideHttpClientTesting()],
  });
  const api = TestBed.inject(HttpTestingController);
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  return {
    api,
    page: () => harness.routeNativeElement as HTMLElement,
    settle: () => harness.fixture.whenStable(),
  };
}
