import lynxPreset from '@lynx-js/tailwind-preset';
import type { Config } from 'tailwindcss';

export default {
  content: ['./src/**/*.{ts,tsx}'],
  presets: [lynxPreset],
} satisfies Config;
