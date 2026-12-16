# 11. One portal and optional Next.js applications for a monorepo

Date: 2026-12-16. Status: proposed. Extends [ADR 0004](0004-monorepo-option.md).

## What the Starter generates today

A monorepo with `auth=oidc` configures one issuer and audience for its Spring services. The local
ZITADEL client supports `pyahu token`. There is no browser client, portal or web app.
[MonorepoRequest](../../services/start/src/main/java/io/pyahu/start/generation/domain/MonorepoRequest.java)
sets every vertical's frontend to `NONE`. The current error for a top-level `frontend` suggests setting it
per vertical, but the [request format](../../services/start/src/main/openapi/start.yaml) has no such field.

For a service with one UI, use the [single-service Next.js starter](https://initializer.pyahu.io/guides/nextjs/).
It includes standalone Pyahu CSS and can use Better Auth with OIDC. That combination remains independent.
The [reference portal](../../examples/portal/) implements the identity flow in this proposal.
Run it locally to test sign-in and session renewal across two instances. The multi-zone routing and
generator changes below remain proposed. **No new generator option is available yet.**

## When to split a UI

Keep related screens in one Next.js application. Use a separate zone for a business area that owns its
releases and can survive another area's outage. One team can keep several services behind one UI.
Crossing a zone boundary loads another document. Save drafts before leaving a form and put shareable
filters in the URL. Use ordinary anchors across zones and Next.js links within a zone.

Choose [Next.js Multi-Zones](https://nextjs.org/docs/app/guides/multi-zones). A single application
would couple UI releases. Runtime federation would add remote loading and shared runtime coordination
for a use case that needs only page navigation. A shared component package gives each build the same
layout without loading another application's JavaScript.

## How a request reaches a zone

| Public path | Owner | Responsibility |
| --- | --- | --- |
| `/`, `/_next/*` | `portal/` | Home, app switcher and portal assets |
| `/api/auth/*`, `/api/platform/*` | Portal server | OIDC callback, session and approved service calls |
| `/orders`, `/orders/*` | `verticals/orders/web/` | Order pages and `/orders/_next/*` |
| `/billing`, `/billing/*` | `verticals/billing/web/` | Billing pages and `/billing/_next/*` |

- Generate the routing table and app switcher from the same sorted list of `verticals/*/web/package.json`
  files. Use the existing vertical name as the path segment. Reject duplicate or reserved web names
  such as `api`, `login` and `logout` before building. Keep existing service-only names valid.
- Use one HTTPS reverse proxy locally and the same route rules at the deployment edge. Match complete
  path segments, preserve the prefix and query string, and send unmatched pages to the portal's normal
  404 handling. Never fall back to another app when a zone fails. Return 503 for that zone.
- Build each vertical with [basePath](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath)
  set to its public prefix. This prefixes both pages and Next.js assets in the tested setup.
  Check public files and image URLs separately. Moving a zone requires a rebuild.
- Use a [deployment ID](https://nextjs.org/docs/app/guides/self-hosting) per application release.
  Serve the same artifact on every replica. Keep old assets available during a rollout.
- A server-rendered zone starts with a public layout. Load private data through the portal after
  checking the session. A bookmarked URL must work without having visited the home page.
  This first version trades a request on entry for keeping session credentials out of zone servers.

## Who owns identity

The portal acts as a [backend for frontend](https://www.rfc-editor.org/rfc/rfc10017.html#section-6.1)
(BFF). It is the only web OIDC client. The [session contract](../contracts/portal-session.openapi.yaml)
defines what a zone can read and how a browser starts or ends a session. Generate the typed client
from that contract. Keep session handling and service permissions out of the Design System.

1. Add a dedicated portal client alongside the CLI client in `pyahu.yaml`. Use a fixed HTTPS origin per
   environment and register its exact `/api/auth/callback/oidc` redirect with ZITADEL. Only the portal
   gets the web credentials. Restrict the public Better Auth surface to the required callback.
2. Use [authorization code with PKCE](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1)
   and S256. Bind state, nonce and the validated return path to a short-lived, single-use transaction.
   Verify the configured issuer, signature, audience, expiry and nonce. Identify a user by issuer and
   subject. Never join accounts on email alone.
3. Keep the existing Better Auth baseline for the fixture. Use a dedicated PostgreSQL store for
   revocable sessions. Enable [OAuth token encryption](https://www.better-auth.com/docs/reference/options)
   for access and refresh tokens. Discard the ID token after validation unless a provider flow needs
   it. Encrypt it separately in that case. Disable [cookie caching](https://www.better-auth.com/docs/concepts/session-management)
   and account cookies so the next request observes revocation. The single-service
   [stateless configuration](../../templates/nextjs-oidc/frontends/web/src/auth.ts) has different tradeoffs.
4. Send only an opaque session handle in a host-only `Secure`, `HttpOnly`, `Path=/`, `SameSite=Strict`
   cookie. The portal owns the public handle and maps it to the internal session. Do not pass
   library session cookies through to the browser. Use a short-lived `SameSite=Lax` transaction cookie
   for the provider's top-level GET callback. Test external deep links and the first session read after the callback.
   Strip cookies and browser authorization headers before forwarding to zone servers. Drop their
   `Set-Cookie` responses. All browser code on the origin must be equally trusted. Untrusted apps need
   a separate origin and a separate review.
5. The BFF maps each approved operation to a fixed method, destination and REST or gRPC client.
   Each vertical owns its adapter and contract. Compile adapters into the portal server for the first
   fixture. Adding an operation requires a portal release. UI-only changes ship independently. Reject arbitrary proxy
   URLs, redirects and undeclared methods. Forward only an access token intended for that service.
   Each [resource server](https://docs.spring.io/spring-security/reference/servlet/oauth2/resource-server/jwt.html)
   validates issuer, signature, time and audience, then enforces permissions and resource ownership.
   A shared audience alone grants no permission. Service-to-service delegation remains outside this decision.
6. Serialize refresh per grant across replicas, replace rotated credentials atomically and discard late
   results after logout. A revoked grant ends the session. A provider outage returns 503 without
   silently signing users out. Never replay a business mutation automatically.
7. Revoke the local session before clearing the cookie. Remove its refresh capability and revoke the
   provider grant when supported. Clear private query caches across tabs and recheck on return from
   browser history. Local logout does not end the provider's SSO session.
   [Provider logout](https://openid.net/specs/openid-connect-rpinitiated-1_0.html) requires a separate
   user action and a [registered post-logout URL](https://zitadel.com/docs/apis/openidoauth/endpoints).

The portal and its store become dependencies for private data. During an outage show a retryable state,
never previously cached private content. Do not log cookies, tokens, authorization codes or user payloads.

## How to share UI and ship changes

Use [npm workspaces](https://docs.npmjs.com/cli/v11/using-npm/workspaces/) for `portal`, `verticals/*/web`
and `packages/*`. The repository already uses npm. One lockfile and ordinary workspace scripts cover
the initial fixture. Revisit pnpm or [Turborepo](https://turborepo.com/docs/crafting-your-repository/caching)
if measured installation or build times justify a migration. Keep the existing Gradle build for services.

- `packages/platform-ui` composes the [Pyahu Design System](https://design.pyahu.io/docs/) shell,
  navigation and states. Pin matching tokens, CSS and React archives. Import CSS once per app.
  Keep product routes, session clients, translation strings and user preferences in the host.
  Share theme and locale across full page loads. Load optional integrations only where used.
- `packages/session-client` exposes the typed browser operations. Keep credentials and Better Auth out of
  its dependencies. Use local React state for controls and a query cache only for data that needs it.
- Run lint, type checks, unit tests, production builds and Playwright for affected web apps. Changes to
  the shell, route list, session contract or lockfile retest all consumers. Build from the repository root
  so each standalone image includes the workspace files it uses. Release each image separately.

## What was tried locally

A disposable experiment used Next.js 16.5.2, React 19.3.1, Pyahu Design System 0.2.0 and three standalone
builds behind a path proxy. Chromium loaded a shared server-rendered Card and CSS in all three zones.
Links replaced the document. With Billing stopped, `/billing` returned 503, `/orders` and `/` returned
200 and `/orders-other` returned 404. This was a routing experiment with public pages. It exercised
neither OIDC nor a rolling deployment. It provides no fixture evidence for a guide.

Two checks on the Better Auth 1.7.10 package affect the fixture. The HTTPS cookie helper prepended
`__Secure-` to an already prefixed name. Check the actual browser cookie against the contract after
login and rotation. In `dist/oauth2/link-account.mjs`, access and refresh tokens pass through the
encryption helper while the ID token is assigned separately. Inspect stored values with synthetic
accounts. Prove that ending one session cannot silently reattach it to another session's grant.

## What must pass before exposing an option

1. **UI.** Test the shell with two brands, both themes, keyboard navigation, narrow layouts and two
   locales. Check focus after navigation and accessible loading, denied, expired and unavailable states.
2. **Identity.** Run the portal against local ZITADEL. Validate the OpenAPI contract and generate its
   TypeScript client in CI. Cover return paths, repeated callbacks, missing CSRF headers,
   wrong issuer and audience, permission denial, concurrent refresh on two replicas,
   logout during refresh, browser history and two tabs. Check logs, storage and browser responses.
3. **Verticals.** Generate two web verticals and one service-only vertical. Verify deep links, REST
   and gRPC calls, an unavailable zone, rolling updates, and one login across zones. Run with a clean
   checkout and verify each image alone. Retain the single-service performance check for each entry.
4. **Generator.** Propose an opt-in list of web vertical names, validated against `verticals`.
   Require OIDC for the first protected fixture. An empty list keeps today's output. Reject unknown
   names and duplicates. Correct the misleading frontend error, then update the form, OpenAPI,
   CLI setup, fixture comparison, option schema, CI and release notes together.
5. **Guides.** Keep all 16 single-service combinations and the existing backend-only fixture passing.
   Add a separate reproducible web fixture and evidence for the behaviors claimed. Publish the
   setup steps once in the guides and link them from the generator and Design System.
