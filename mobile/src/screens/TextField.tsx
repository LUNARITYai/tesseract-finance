import { useEffect, useRef } from 'react';

export interface TextFieldProps {
  /** Selector id; the native element is addressed by it to set its text. */
  id: string;
  value: string;
  onChange: (value: string) => void;
  type?: 'text' | 'digit';
  placeholder?: string;
  maxlength: number;
}

/**
 * A single-line text field whose text follows `value`. The native `<input>` shows only what the user
 * typed or what `setValue` put there, so a `value` that changes from outside (the Today button, a form
 * filled for editing) is pushed in with `setValue`.
 */
export function TextField({ id, value, onChange, type = 'text', placeholder, maxlength }: TextFieldProps) {
  const shown = useRef('');

  useEffect(() => {
    if (value === shown.current) return;
    shown.current = value;
    try {
      lynx.createSelectorQuery().select(`#${id}`).invoke({ method: 'setValue', params: { value } }).exec();
    } catch {
      // The Rstest environment has no native `<input>` to address; the `value` attribute below is what it reads.
    }
  }, [id, value]);

  return (
    <input
      id={id}
      data-testid={id}
      className="px-3 py-2 border border-gray-300 rounded"
      type={type}
      maxlength={maxlength}
      placeholder={placeholder}
      // The runtime accepts `value` too (agent-lynx and the tests read it); the typings do not list it.
      {...({ value } as object)}
      bindinput={(e: { detail: { value: string } }) => {
        shown.current = e.detail.value;
        onChange(e.detail.value);
      }}
    />
  );
}
