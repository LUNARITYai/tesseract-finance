import { computed, inject } from '@angular/core';

import { CategoriesService } from './categories';
import { TagsService } from './tags';

/**
 * The Categories and Tags a page offers in its dropdowns and uses to turn ids into names.
 *
 * Call it once from a component field initializer. Both lists are empty until they arrive, and
 * stay empty if they fail: show `error` with `<app-api-error>`.
 */
export function injectLookup() {
  const categories = inject(CategoriesService).list();
  const tags = inject(TagsService).list();
  // value() throws while a resource is in error, so always ask hasValue() first.
  const categoryList = computed(() => (categories.hasValue() ? categories.value() : []));
  const names = computed(() => new Map(categoryList().map(({ id, name }) => [id, name])));

  return {
    categories: categoryList,
    tags: computed(() => (tags.hasValue() ? tags.value() : [])),
    error: computed(() => categories.error() ?? tags.error()),
    /** Empty for no Category, or while the Categories are not loaded. */
    categoryName: (id: string | null) => (id && names().get(id)) || '',
  };
}
