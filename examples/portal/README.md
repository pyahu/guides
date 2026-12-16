# One login across three Next.js apps

Sign in once with ZITADEL. Move between Orders, Billing and the portal with the same session, language
and theme. Each app has its own Next.js build and uses the [Pyahu Design System](https://design.pyahu.io/docs/#build-a-portal).

This is a local example of [ADR 0011](../../docs/adr/0011-portal-and-web-verticals.md).
For Spring services, [generate a monorepo](https://start.pyahu.io/?layout=monorepo&verticals=orders,billing,inventory&auth=oidc&webVerticals=orders,billing). This example uses synthetic purchases and local
Node.js resource servers. It does not access real orders, process payments or require a cloud account.

## Run locally

Use Node.js from [.node-version](.node-version), Docker, k3d and the [Pyahu CLI](https://cli.pyahu.io) at or above [the minimum version](.pyahu-version).
From this directory, run the following commands.

```sh
npm ci
pyahu up --no-global-config --no-input
npm run setup
npm run dev
```

1. Open [open orders](https://localhost:3443/orders/open) and choose **Sign in with ZITADEL**.
   Use the `developer` test user under `services.zitadel.users` in [pyahu.yaml](pyahu.yaml).
   The browser returns to the same filter.
2. Switch the theme and language. Open Billing from the app switcher. Compare its order references
   with the [orders list](https://localhost:3443/orders).
3. Open the [portal](https://localhost:3443/) in another tab. Sign out from the user menu.
   Both tabs should hide private data. The provider may keep its own SSO session.

The CLI starts PostgreSQL on port 15438 and ZITADEL at `https://zitadel.localhost`. It writes web
credentials and certificate settings to `.env.oidc.local`. Setup creates a local secret in
`.env.portal.local` once and migrates the dedicated database. Keep both files and `.pyahu/` private.
To inspect the local certificate, run `pyahu certs status`. Use `pyahu certs trust` only if you intend
to add the Pyahu CA to your machine's trust store.

Stop the apps with Ctrl+C. To remove the local stack, run `pyahu down --no-global-config` here.

## Follow a request

| Browser path                | Code                              | Data source                                                                                               |
| --------------------------- | --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `/`, `/account`             | [Portal](portal/src/app/)         | [Session contract](../../docs/contracts/portal-session.openapi.yaml)                                      |
| `/orders`, `/orders/open`   | [Orders](verticals/orders/web/)   | [REST adapter](verticals/orders/api/client.ts) combines orders and the [catalog](verticals/catalog/api/)  |
| `/billing`, `/billing/open` | [Billing](verticals/billing/web/) | [gRPC adapter](verticals/billing/api/client.ts) calls [ListInvoices](verticals/billing/api/invoice.proto) |

The [edge](scripts/edge.mjs) routes by path segment. It removes cookies and authorization headers
before forwarding to a web vertical and drops cookies set by that server. All apps share one browser
origin and must be equally trusted. Each app renders the [shared shell](packages/platform-ui/) and
uses the [session client](packages/session-client/) before requesting private records.

Only the portal handles [OIDC](portal/src/server/auth.ts) and stores [encrypted grants](portal/src/server/store.ts).
The browser holds an opaque HTTP-only session cookie. The portal maps each authorized read to a fixed
operation. The [local services](scripts/resources.ts) check the access token separately and derive
the sample records from its subject. Replace these examples with your own services, authorization
rules and protected network connections before deploying.

## Try a second account

Open a private window as the reviewer using [pyahu.yaml](pyahu.yaml).
Orders opens in read-only mode. Billing stays hidden and its API denies access.
The developer can also export JSON. In the developer window, open [Users and access](https://localhost:3443/account/access)
and verify with ZITADEL. Give the reviewer Operator for Orders and reload their window.
Restore Viewer for Orders before running browser tests. The editor writes directly to ZITADEL.

The CLI seeds grants and project owners once. On an existing stack, add the `portal.manage` role
to the developer in ZITADEL if it is missing, then run `npm run setup` to apply the session migration.

See [the access policy](../../docs/adr/0011-portal-and-web-verticals.md#application-access).

## Build and verify

Stop the dev server and leave the stack running. Run the following in the workspace root.

```sh
npm run api:check
npm run verify
npm run build
npx playwright install chromium
npm run test:e2e
npm run test:images
```

- `npm run api` updates the session types, Protobuf client and app switcher. The [registry](scripts/registry.mjs)
  discovers `verticals/*/web/package.json`. Catalog has no web package, so it gets no page or navigation entry.
- `npm run build -- orders` builds Orders alone. After a full build, `npm run start:local` serves the
  standalone apps. The local stack uses ports 3443–3446, 3460–3462 and 3470–3471.
- [Browser tests](e2e/portal.spec.ts) run two portal instances, exercise one login across all apps and
  check the initial script budget for each. Only the test browser accepts untrusted local certificates.
- [Image tests](scripts/images.mjs) serve each app in a read-only container, switch Orders releases,
  request an earlier asset and stop Billing. These checks cover routing and public pages.
  Authenticated tests use the local processes with the CLI certificate bundle.
