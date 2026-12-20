# TesseractFinance mobile

The mobile client, built with Lynx (ReactLynx): Rsbuild, TypeScript, React Router (memory router),
Tailwind v3 with the Lynx preset, and lynx-ui. It talks only to the Rust API in [../api](../api).
Why Lynx: [ADR 0003](../docs/adr/0003-lynx-for-mobile.md).

It needs Node 24.15+ or 26+, like the test UI in [../web](../web).

## Install, test, lint

```bash
cd mobile
npm ci
npm test              # Rstest + the ReactLynx testing library
npm run lint
npm run typecheck
npm run build         # dist/main.lynx.bundle
```

Tests render the whole app on a route through `renderApp(route, answer)` in
`src/test/renderApp.tsx`. It stubs the global `fetch`: every request is recorded in `requests`
and answered by `answer`. See `src/__tests__/` for examples. The scaffold uses Rstest, not
Vitest, because the ReactLynx testing library ships a config for it.

## Run

```bash
npm run dev           # http://localhost:3000/main.lynx.bundle, QR code in the terminal
```

The app is not a standalone app: it runs in Lynx Explorer, loaded from the dev server.

### You, on the iOS Simulator

Lynx Explorer is prebuilt for the iOS Simulator only. Install it from the
[Lynx Explorer docs](https://lynxjs.org/next/guide/start/quick-start.html), start `npm run dev`,
and open `http://localhost:3000/main.lynx.bundle` in it (the simulator shares the host's network).

## Agents: how to run and see the app

Agents use **the Lynx Simulator on macOS** (`agent-lynx simulator`). It renders the real bundle
in a native host on the Mac, and `agent-lynx` snapshots, taps and screenshots it. This loop was
run end to end for ticket #71.

**Why not the Android emulator?** The plan (ADR 0003) was Lynx Explorer on the Android
emulator. On the machine where this was set up, neither the Android SDK nor Java was installed, so
the emulator connection could not be tried. If you have an emulator, `agent-lynx list-clients`
should find Lynx Explorer through `adb` (docs: [lynx-devtool skill](../.claude/skills/lynx-devtool));
treat that path as unconfirmed until someone records it here.

Read the `lynx-devtool` skill before debugging. Every `agent-lynx` command below runs in `mobile/`.

1. **Start the Rust API** (only when the screen needs data; the start screen does not), from the
   repo root, see [../README.md](../README.md):
   `docker compose up -d db`, then `cargo run` in `api/`.
2. **Start the dev server**, in the background: `npm run dev`. The bundle is at
   `http://localhost:3000/main.lynx.bundle`. (If a repo hook refuses a second dev server because
   the `agent-lynx` daemon runs on port 21783, that is not a dev server: prefix `DEVSERVERS_ALLOW=1`.)
3. **Start the simulator** and keep the `clientId` it prints (`simulator:localhost:<port>`):
   `npx agent-lynx simulator run`. The first run downloads the native host.
4. **Open the app**; keep the `session_id` of the new session:
   `npx agent-lynx open http://localhost:3000/main.lynx.bundle --client <clientId> --simulator-window-width 390 --simulator-window-height 844`
   then `npx agent-lynx list-sessions --client <clientId>`.
5. **Snapshot** (element tree with `@eN` refs):
   `npx agent-lynx snapshot --client <clientId> --session <sessionId>`.
6. **Screenshot**, annotated with refs:
   `npx agent-lynx screenshot --annotate --client <clientId> --session <sessionId>`. It writes
   `screenshot-<time>.jpeg` in the current directory: run it in `docs/screenshots/` and rename
   the file. Use synthetic data only.
7. **Act**: `tap @e3`, `fill @e5 "12.50"`, `scroll`, and the like (see the skill), with the same
   `--client` and `--session`.
8. **Stop**: `npx agent-lynx simulator stop --client <clientId>`, and stop the dev server.

**Limits of the simulator** (Lynxtron 0.0.34):

- `fetch` never settles there, and the simulator's `fetch` is not the bare global the client calls.
  So check network behaviour in Lynx Explorer on a device or emulator. For simulator checks, put a
  temporary synthetic stub of `apiRequest` in `src/api/client.ts` (in-memory data, answering the
  paths the screen uses) and revert it before committing.
- Pull-to-refresh was not verified in the simulator.
- The native `<input>` shows only typed text or what `setValue` put there. That is why `TextField`
  calls `setValue` through a selector query when `value` changes from outside.

The Rust API runs on the host. In the simulator it is `http://localhost:<port>`; on the Android
emulator the host is `http://10.0.2.2:<port>`.

## Agent tooling in the repo

- Skills in [../.claude/skills](../.claude/skills) (lynx-community/skills, locked in
  [../skills-lock.json](../skills-lock.json); update with `npx skills update`).
- MCP servers `lynx-devtool` and `lynx-docs` in [../.mcp.json](../.mcp.json).
- `agent-lynx` is a dev dependency here, so run it with `npx agent-lynx`.
