import '@testing-library/jest-dom';
import { expect, test } from '@rstest/core';

import { renderApp } from '../test/renderApp.js';

test('the app opens on a start screen titled TesseractFinance', async () => {
  const { findByText } = renderApp('/');

  expect(await findByText('TesseractFinance')).toBeInTheDocument();
});

test('an unknown route does not crash the app and sends no request', async () => {
  const { requests, findByText } = renderApp('/nowhere');

  expect(await findByText('TesseractFinance')).toBeInTheDocument();
  expect(requests).toEqual([]);
});
