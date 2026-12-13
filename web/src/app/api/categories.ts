import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';

import { Category } from './models';

/** Every Category request the UI makes. */
@Service()
export class CategoriesService {
  /** Global categories and the user's own, sorted by name. Call from an injection context. */
  list() {
    return httpResource<Category[]>(() => '/api/v1/categories');
  }
}
