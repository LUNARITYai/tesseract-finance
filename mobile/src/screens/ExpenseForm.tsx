import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { listCategories, listTags } from '../api/expenses.js';
import { queryKeys } from '../api/queryKeys.js';
import { TextField } from './TextField.js';
import { MAX_DESCRIPTION, checkDraft, draftToValues, emptyDraft, explainFailure, localDate } from './expenseFormRules.js';
import type { ExpenseFormDraft, ExpenseFormValues, FieldErrors } from './expenseFormRules.js';

export interface ExpenseFormProps {
  /** Starting values; a new Expense when omitted. */
  initial?: ExpenseFormDraft;
  submitLabel: string;
  /** Sends the values; rejects with the API's error when it refuses them. */
  onSubmit: (values: ExpenseFormValues) => Promise<void>;
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <view className="flex flex-col mt-4">
      <text className="mb-1 text-sm font-semibold text-gray-700">{label}</text>
      {children}
      {error && <text className="mt-1 text-sm text-red-600">{error}</text>}
    </view>
  );
}

function Chip({ label, selected, onTap }: { label: string; selected: boolean; onTap: () => void }) {
  return (
    <view
      className={`px-3 py-1 mb-2 mr-2 rounded-full border ${selected ? 'bg-blue-600 border-blue-600' : 'bg-white border-gray-300'}`}
      bindtap={onTap}
    >
      <text className={selected ? 'text-white' : 'text-gray-800'}>{label}</text>
    </view>
  );
}

function ActionButton({ label, onTap }: { label: string; onTap: () => void }) {
  return (
    <view className="px-3 py-1 mb-2 mr-2 rounded-full border bg-white border-gray-300" bindtap={onTap}>
      <text className="text-gray-800">{label}</text>
    </view>
  );
}

/** The Expense form, for a new Expense and for changing one. */
export function ExpenseForm({ initial, submitLabel, onSubmit }: ExpenseFormProps) {
  const [draft, setDraft] = useState<ExpenseFormDraft>(() => initial ?? emptyDraft());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | undefined>();
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const categories = useQuery({ queryKey: queryKeys.categories, queryFn: listCategories });
  const tags = useQuery({ queryKey: queryKeys.tags, queryFn: listTags });

  const set = <K extends keyof ExpenseFormDraft>(key: K, value: ExpenseFormDraft[K]) =>
    setDraft((current) => ({ ...current, [key]: value }));

  const save = async () => {
    'background only';
    if (inFlight.current) return;
    const found = checkDraft(draft);
    setFormError(undefined);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    inFlight.current = true;
    setSending(true);
    try {
      await onSubmit(draftToValues(draft));
    } catch (error) {
      const { fields, form } = explainFailure(error);
      setErrors(fields);
      setFormError(form);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const toggleTag = (id: string) =>
    set('tagIds', draft.tagIds.includes(id) ? draft.tagIds.filter((t) => t !== id) : [...draft.tagIds, id]);

  return (
    <scroll-view className="w-full flex-1 px-4 pb-6" scroll-orientation="vertical">
      {formError && (
        <view className="p-3 mt-4 bg-red-100 rounded">
          <text className="text-red-800" data-testid="form-error">{formError}</text>
        </view>
      )}

      <Field label="Amount" error={errors.amount}>
        <TextField id="amount" type="digit" maxlength={20} placeholder="0.00" value={draft.amount} onChange={(v) => set('amount', v)} />
      </Field>

      <Field label="Currency" error={errors.currency}>
        <TextField id="currency" type="text" maxlength={3} value={draft.currency} onChange={(v) => set('currency', v)} />
      </Field>

      <Field label="Date" error={errors.date}>
        <TextField id="date" type="text" maxlength={10} placeholder="YYYY-MM-DD" value={draft.date} onChange={(v) => set('date', v)} />
        <view className="flex flex-row mt-2">
          <ActionButton label="Today" onTap={() => set('date', localDate())} />
          <ActionButton label="Yesterday" onTap={() => set('date', localDate(1))} />
        </view>
      </Field>

      <Field label="Description" error={errors.description}>
        <TextField id="description" type="text" maxlength={MAX_DESCRIPTION} value={draft.description} onChange={(v) => set('description', v)} />
      </Field>

      <Field label="Category" error={errors.category_id}>
        <view className="flex flex-row flex-wrap">
          {(categories.data ?? []).map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              selected={draft.categoryId === c.id}
              onTap={() => set('categoryId', draft.categoryId === c.id ? null : c.id)}
            />
          ))}
        </view>
      </Field>

      <Field label="Tags" error={errors.tag_ids}>
        <view className="flex flex-row flex-wrap">
          {(tags.data ?? []).map((t) => (
            <Chip key={t.id} label={t.name} selected={draft.tagIds.includes(t.id)} onTap={() => toggleTag(t.id)} />
          ))}
        </view>
      </Field>

      <Field label="Planned expense" error={errors.is_planned}>
        <view className="flex flex-row">
          <Chip label="Planned" selected={draft.isPlanned} onTap={() => set('isPlanned', !draft.isPlanned)} />
        </view>
      </Field>

      <view
        className={`items-center py-3 mt-6 rounded ${sending ? 'bg-gray-400' : 'bg-blue-600'}`}
        data-testid="save"
        bindtap={sending ? undefined : save}
      >
        <text className="font-semibold text-white">{sending ? 'Saving…' : submitLabel}</text>
      </view>
    </scroll-view>
  );
}
