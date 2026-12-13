import { Component, input } from '@angular/core';
import { FieldTree } from '@angular/forms/signals';

/**
 * A field's validation messages, shown once it has been touched:
 * `<app-field-errors [field]="form.amount" />`.
 */
@Component({
  selector: 'app-field-errors',
  template: `
    @if (field()().touched()) {
      @for (error of field()().errors(); track error) {
        <small>{{ error.message }}</small>
      }
    }
  `,
})
export class FieldErrors {
  readonly field = input.required<FieldTree<string>>();
}
