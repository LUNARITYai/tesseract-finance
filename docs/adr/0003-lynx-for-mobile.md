# Build the mobile client in Lynx, not React Native

The mobile client lives in `mobile/` and is built with Lynx (ReactLynx), mainly to learn it and because its tooling is made for coding agents: the agent-lynx CLI, the Lynx DevTool MCP and the lynx-community skills let an agent run the app, read its element tree, tap and take screenshots. It talks only to the Rust API, over the same HTTP contract as the Angular test UI, and has no auth until M5.

It is a real client for personal use, not a test UI, but in M7 it runs in Lynx Explorer from the dev server. A standalone app on the phone (a native host app) is Later.

## Considered Options

- **React Native with Expo.** The obvious choice, and the first one considered. Rejected: agent-lynx works only with Lynx apps, and getting its agent tooling was the point. Expo's ready-made camera and image picker are what we give up.

## Consequences

- The mobile work is split by API readiness: M7 Mobile: Expenses after R1, M8 Mobile: Receipts after R2.
- iOS first for the user, but agents verify on the Android emulator with Lynx Explorer: agent-lynx and the DevTool MCP find iOS only on a physical device over USB, and Lynx Explorer ships prebuilt for the iOS Simulator only. If the emulator cannot be reached, agents fall back to the Lynx Simulator on macOS.
- Lynx `fetch` has no `FormData` or `Blob`, and Lynx Explorer has no camera, so Receipt upload needs a native host: Sparkling (TikTok's app framework, with `sparkling-media`) or our own native module. The M8 spec decides which.
- The agent skills (lynx-community/skills) and the MCP servers (`lynx-devtool`, `lynx-docs`) are installed in the repo, not per user, so every agent session has them.
