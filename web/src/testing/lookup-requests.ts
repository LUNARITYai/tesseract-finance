import { HttpTestingController } from '@angular/common/http/testing';

import { aCategory, aTag } from './fixtures';

/** Answers the two requests a page makes for its dropdowns and Category names. */
export function answerLookup(api: HttpTestingController) {
  api
    .expectOne('/api/v1/categories')
    .flush([aCategory(), aCategory({ id: 'travel', name: 'Travel', is_global: false })]);
  api.expectOne('/api/v1/tags').flush([aTag(), aTag({ id: 'work', name: 'Work' })]);
}
