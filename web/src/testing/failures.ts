import { TestRequest } from '@angular/common/http/testing';

const answerWith = (status: number) => (request: TestRequest) =>
  request.flush({ detail: 'Try later' }, { status, statusText: 'Error' });

/** The ways a submit can fail, each with what the form then says. */
export const FAILURES = [
  {
    name: 'a network error',
    fail: (request: TestRequest) => request.error(new ProgressEvent('error')),
    message: "The API can't be reached. Start it on localhost:8000 and try again.",
  },
  { name: 'a 500', fail: answerWith(500), message: 'Try later' },
  { name: 'a 422', fail: answerWith(422), message: 'Try later' },
];
