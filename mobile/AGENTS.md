# AGENTS.md

The mobile client (ReactLynx). Setup, commands and how to run and see the app: `README.md`.

Before writing ReactLynx code, load the `reactlynx-best-practices` skill (dual-thread rules: no `fetch` or other background-only code during render). Use `lynx-ui` for components and `lynx-api-docs` for elements and CSS. Lynx docs: <https://lynxjs.org/next/llms.txt>.

- `npm run test` runs Rstest. UI tests go through `renderApp(route, answer)` in `src/test/renderApp.tsx`, never into components.
- Verify UI changes in the Lynx Simulator with `agent-lynx` (see `README.md`).
