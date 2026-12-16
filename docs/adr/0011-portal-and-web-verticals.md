# 11. One portal and optional Next.js applications for a monorepo

Date: 2026-12-16. Status: accepted. Extends [ADR 0004](0004-monorepo-option.md).

## Generate a portal

Select Next.js for the verticals that need a UI. The Starter enables OpenID Connect.
In the [API](../../services/start/src/main/openapi/start.yaml), pass `layout=monorepo`, `auth=oidc`,
`verticals=orders,billing,inventory` and `webVerticals=orders,billing`. The portal owns the browser
login. The CLI keeps its own client. Inventory gets a Spring service only.
Omit `webVerticals` for a backend-only monorepo. A single service still uses `frontend=nextjs`.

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

## What the reference workspace covers

The [browser tests](../../examples/portal/e2e/portal.spec.ts) use local ZITADEL, PostgreSQL and
two portal replicas. The local Node.js services exercise REST and gRPC with synthetic data.
The [image tests](../../examples/portal/scripts/images.mjs) check standalone builds, old assets
during a release change and an unavailable web vertical. The [edge tests](../../examples/portal/tests/edge.test.ts)
check the credential boundary between the portal and the web servers.

## Application access

ZITADEL owns users and project authorizations. Only the local CLI seeds example grants.
The portal exposes `Users and access` to users with `portal.manage`. Before showing assignments or
saving changes it verifies `PROJECT_OWNER` membership for the exact project and organization in
ZITADEL. The editor uses a separate authorization code flow with PKCE and the ZITADEL API audience.
The subject must match the portal session. The encrypted token is usable in the editor for at most
ten minutes, has no refresh grant and is never forwarded to business services. Logout removes it.

The directory lists project assignments, not the whole organization. A first grant uses the user ID
from Account. Clients cannot supply a project, organization or assignment ID. The server reads the
current assignment before writing. It refuses self-edits and stale forms, preserves unrelated roles
and removes an assignment only when no keys remain. ZITADEL records the acting user. A simultaneous
external edit between the read and write is still possible because the API replaces the role list.
PostgreSQL stores sessions and encrypted tokens. It cannot grant access.

The provider adapter reads UserInfo for the signed-in subject, exact project and granting
organization on each protected request. A viewer can open the assigned application.
An operator can also export the sample data or call a generated service operation.
Unrecognized roles grant nothing. Spring validates its own bearer token and checks the
current operator grant even when a caller bypasses the portal. Backend-only services
retain their original policy. Keep domain checks such as order ownership in the service.

A provider outage can block access. This cost avoids relying on stale token claims after
revocation. The session contract exposes only application IDs and normalized roles.
A future provider must supply and test its own mapping and revocation semantics.

For upgrades, recreate the approved grants in ZITADEL first. Remove the old bootstrap
settings and review retention of historical audit records separately. Existing local grants
are ignored. No migration drops user data.
