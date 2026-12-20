import { cleanup, render } from '@lynx-js/react/testing-library';
import { afterEach } from '@rstest/core';

import { App } from '../App.js';

/** What the app sent through `fetch`. */
export interface RecordedRequest {
  method: string;
  url: string;
  body: unknown;
}

/** What a test answers a request with. */
export interface StubbedResponse {
  status?: number;
  body?: unknown;
}

export type Answer = (request: RecordedRequest) => StubbedResponse | Promise<StubbedResponse>;

const unanswered: Answer = (request) => {
  throw new Error(`Unexpected request: ${request.method} ${request.url}`);
};

let rendering = false;

function installAnimationFrame() {
  const l = lynx as unknown as { requestAnimationFrame?: (callback: () => void) => number };
  // Frames still queued when a test ends are dropped: they would run against a torn-down environment.
  l.requestAnimationFrame ??= (callback) => setTimeout(() => rendering && callback(), 0) as unknown as number;
  rendering = true;
}

afterEach(() => {
  cleanup();
  rendering = false;
});

/**
 * Renders the whole app with its real router at `route`. The global `fetch` is replaced:
 * every request is recorded in `requests` and answered by `answer`; UI methods the app invokes
 * on elements (such as `finishRefresh`) are recorded in `uiMethods`.
 */
export function renderApp(route: string, answer: Answer = unanswered) {
  const requests: RecordedRequest[] = [];
  const uiMethods: string[] = [];

  // The test environment cannot invoke UI methods; record them instead.
  (lynx as unknown as { createSelectorQuery: unknown }).createSelectorQuery = () => ({
    select: () => ({
      invoke: ({ method }: { method: string }) => ({ exec: () => void uiMethods.push(method) }),
    }),
  });

  // lynx-ui's Dialog schedules its enter and leave animations with it; the test environment has none.
  installAnimationFrame();

  globalThis.fetch = (async (input: unknown, init?: { method?: string; body?: string }) => {
    const recorded: RecordedRequest = {
      method: init?.method ?? 'GET',
      url: String(input),
      body: init?.body === undefined ? undefined : JSON.parse(init.body),
    };
    requests.push(recorded);
    const { status = 200, body } = await answer(recorded);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => body,
      text: async () => JSON.stringify(body),
    };
  }) as unknown as typeof fetch;

  return { ...render(<App initialRoute={route} />), requests, uiMethods };
}
