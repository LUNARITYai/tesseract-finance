import { withLynxConfig } from '@lynx-js/react/testing-library/rstest-config';
import { defineConfig } from '@rstest/core';

export default defineConfig({
  extends: withLynxConfig(),
  resolve: {
    // Dependencies such as TanStack Query import React's JSX runtime. Without this alias they get
    // the real React's runtime next to ReactLynx's `react`, and every render throws.
    alias: {
      'react/jsx-runtime': '@lynx-js/react/jsx-runtime',
      'react/jsx-dev-runtime': '@lynx-js/react/jsx-dev-runtime',
    },
  },
});
