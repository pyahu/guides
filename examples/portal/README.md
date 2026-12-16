# Next.js portal with ZITADEL

Run a portal with real OpenID Connect sign-in, a PostgreSQL session store and the
[Pyahu Design System](https://design.pyahu.io/docs/#build-a-portal). The portal owns the browser session.
This local example implements the identity part of [ADR 0011](../../docs/adr/0011-portal-and-web-verticals.md).
The Starter still generates backend-only monorepos. Web verticals and service permissions are future work.

## Run locally

Use Node.js from [.node-version](.node-version), Docker, k3d and the [Pyahu CLI](https://cli.pyahu.io).
From this directory, run the following commands.

```sh
npm ci
pyahu up --no-global-config --no-input
npm run setup
npm run dev
```

Open [the account page](https://localhost:3443/account). Choose **Sign in with ZITADEL** and use
the local test user under `services.zitadel.users` in [pyahu.yaml](pyahu.yaml).
After sign-in you should land back on the account page. Open a second tab and sign out in the first.
Both tabs should hide the account. The provider may keep its own SSO session.

- The CLI starts PostgreSQL on port 15438 and ZITADEL at `https://zitadel.localhost`. It writes the
  web client credentials and certificate settings to `.env.oidc.local`. Keep that file private.
- If the browser does not trust the local certificate, inspect it with `pyahu certs status`.
  Use `pyahu certs trust` only if you intend to add the Pyahu CA to your machine's trust store.
- Setup creates a local secret in `.env.portal.local` once and migrates the dedicated database.
  You can run setup again. Keep both env files and `.pyahu/` out of source control.
- Stop Next.js with Ctrl+C. To remove this example's local stack, run `pyahu down --no-global-config`
  from this directory.

## Follow one session

1. [The browser client](src/app/use-session.ts) sends the current page to the portal. The server
   accepts only registered routes and checks the origin and mutation header.
2. [The callback](src/server/auth.ts) consumes a short-lived transaction once. Better Auth handles
   authorization code flow with PKCE. The portal verifies the access token and matches the subject
   with the provider profile.
3. [The session store](src/server/store.ts) maps an opaque HTTP-only cookie to one login. It encrypts
   the grant and serializes refresh and logout in PostgreSQL. The browser reads only the local user ID
   and display name. See the [API contract](../../docs/contracts/portal-session.openapi.yaml).
4. Sign-out removes that login before attempting provider revocation. Another browser's login remains
   independent. The demo uses an eight-hour session limit and checks the active tab every minute.

## Verify the example

Stop the dev server and leave the local stack running. Playwright starts two instances of the same
build on loopback ports 3443–3446. The test browser accepts the local certificate. The servers still
verify ZITADEL with the CLI's CA bundle.

```sh
npm run api:check
npm run verify
npm run build
npx playwright install chromium
npm run test:e2e
```

The [browser tests](e2e/portal.spec.ts) exercise login, return paths, callback replay, concurrent
refresh, logout, expiration and browser history. The tests simulate denied and unavailable responses
to check the UI. Run `npm run api` after changing the contract. Never use these local credentials,
the development proxy or the test settings for a public deployment.
