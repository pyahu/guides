# The web frontend

Read the root `AGENTS.md` first: its rules hold here too. This frontend follows the
[Next.js guide](../../.agents/skills/pyahu-production-guides/guides/nextjs.md)[[#grpc]] and
[gRPC behind a Next.js frontend](../../.agents/skills/pyahu-production-guides/guides/grpc-frontend.md)[[/grpc]] of the
project's baseline: read the step behind a change before you make it.

The starter includes [Pyahu Design System](https://design.pyahu.io/docs/) styles in `src/app/pyahu.css`. Keep application styles and token overrides
in `src/app/globals.css` and scope page styles with CSS Modules. Set `data-py-theme` on the root layout to `auto`, `light` or `dark`.

Run `npm run verify` before committing. For browser tests, run `npx playwright install chromium` once,
then `npm run test:e2e`.

`next dev` keeps the block below in sync with the installed Next.js. Leave it in place and commit it when it changes.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
