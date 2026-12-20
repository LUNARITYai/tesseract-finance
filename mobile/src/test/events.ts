declare const lynxTestingEnv: { switchToBackgroundThread(): void; switchToMainThread(): void };
declare const __MAIN_THREAD__: boolean;

/**
 * Types `value` into an `<input>` the way the native element reports it: a `bindinput` event with
 * `detail.value`. The testing library's `fireEvent` refuses `<input>` (jsdom knows it as a real
 * HTML input), so the event is dispatched by hand, on the background thread like `fireEvent` does.
 */
export function typeInto(element: Element, value: string) {
  const event = new Event('bindEvent:input');
  Object.assign(event, { eventType: 'bindEvent', eventName: 'input', detail: { value } });
  const wasMainThread = __MAIN_THREAD__;
  lynxTestingEnv.switchToBackgroundThread();
  element.dispatchEvent(event);
  if (wasMainThread) lynxTestingEnv.switchToMainThread();
}
