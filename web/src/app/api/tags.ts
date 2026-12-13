import { httpResource } from '@angular/common/http';
import { Service } from '@angular/core';

import { Tag } from './models';

/** Every Tag request the UI makes. */
@Service()
export class TagsService {
  /** The user's Tags, sorted by name. Call from an injection context. */
  list() {
    return httpResource<Tag[]>(() => '/api/v1/tags');
  }
}
