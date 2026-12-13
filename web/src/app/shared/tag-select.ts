import { Component, input, model } from '@angular/core';
import { FormValueControl } from '@angular/forms/signals';

import { Tag } from '../api/models';

/**
 * A multi-select of Tag ids, because `<select multiple>` cannot bind a form field itself:
 * `<app-tag-select [formField]="form.tagIds" [tags]="lookup.tags()" />`.
 */
@Component({
  selector: 'app-tag-select',
  template: `
    <select multiple (change)="pick($event)">
      @for (tag of tags(); track tag.id) {
        <option [value]="tag.id" [selected]="value().includes(tag.id)">{{ tag.name }}</option>
      }
    </select>
  `,
})
export class TagSelect implements FormValueControl<string[]> {
  readonly value = model<string[]>([]);
  readonly tags = input.required<Tag[]>();

  protected pick(event: Event): void {
    const { selectedOptions } = event.target as HTMLSelectElement;
    this.value.set([...selectedOptions].map((option) => option.value));
  }
}
