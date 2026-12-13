/** Drives a form in a rendered page by the text of its labels. */

type Control = HTMLInputElement | HTMLSelectElement;

export function field<E extends Control = HTMLInputElement>(page: HTMLElement, label: string) {
  const match = [...page.querySelectorAll('label')].find((l) =>
    l.textContent?.trim().startsWith(label),
  );
  return match!.querySelector('input, select') as E;
}

/** Types or picks a value the way a user does, firing the events a browser does. */
export function enter(page: HTMLElement, label: string, value: string) {
  const control = field<Control>(page, label);
  control.value = value;
  control.dispatchEvent(new Event('input', { bubbles: true }));
  if (control instanceof HTMLSelectElement) control.dispatchEvent(new Event('change'));
}

export function pickTags(page: HTMLElement, ...ids: string[]) {
  const select = field<HTMLSelectElement>(page, 'Tags');
  for (const option of select.options) option.selected = ids.includes(option.value);
  select.dispatchEvent(new Event('change'));
}

export function submit(page: HTMLElement) {
  page.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
}

/** The validation and API messages on the form. */
export const messages = (page: HTMLElement) =>
  [...page.querySelectorAll('form small, form [role="alert"]')].map((m) => m.textContent!.trim());
