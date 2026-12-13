import { Component, input, model } from '@angular/core';
import { FormValueControl } from '@angular/forms/signals';

import { Category } from '../api/models';

/**
 * A dropdown of one Category or none (`''`). Use it as a form control:
 * `<app-category-select [formField]="form.categoryId" [categories]="lookup.categories()" />`.
 */
@Component({
  selector: 'app-category-select',
  template: `
    <select (change)="pick($event)">
      <option value="">None</option>
      @for (category of categories(); track category.id) {
        <!-- Marked on the option, so a value set before the Categories arrive still shows. -->
        <option [value]="category.id" [selected]="category.id === value()">
          {{ category.name }}
        </option>
      }
    </select>
  `,
})
export class CategorySelect implements FormValueControl<string> {
  readonly value = model('');
  readonly categories = input.required<Category[]>();

  protected pick(event: Event): void {
    this.value.set((event.target as HTMLSelectElement).value);
  }
}
