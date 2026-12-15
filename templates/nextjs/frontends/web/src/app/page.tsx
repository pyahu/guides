[[#oidc]]
import { headers } from 'next/headers';
[[/oidc]]
[[^oidc]]
import { connection } from 'next/server';
[[/oidc]]
[[^grpc]]
import { api } from '@/api/client';
[[/grpc]]
[[#grpc]]
import { getPong } from '@/api/client';
[[/grpc]]
[[#oidc]]
import { auth } from '@/auth';
import { signIn } from './actions';
[[/oidc]]

// Rendered on the server for every request: the service's address[[#oidc]] and the token[[/oidc]] never reach the browser
// (Next.js guide, steps 1 and 4).
export default async function Home() {
[[#oidc]]
  const requestHeaders = await headers();
  // The session is checked here, where the data is read (step 3).
  const session = await auth().api.getSession({ headers: requestHeaders });
  if (!session) {
    return (
      <section className="py-card" aria-labelledby="access">
        <h2 id="access">Sign in to continue</h2>
        <p>Use your account to check the connection to this service.</p>
        <form action={signIn} className="action">
          <button className="py-button py-button--primary" type="submit">Sign in</button>
        </form>
      </section>
    );
  }
  const { accessToken } = await auth().api.getAccessToken({
    body: { useAccountCookie: true },
    headers: requestHeaders,
  });
[[^grpc]]
  const { data } = await api(accessToken)
    .GET('/ping')
    .catch(() => ({ data: undefined }));
[[/grpc]]
[[#grpc]]
  const data = await getPong(accessToken);
[[/grpc]]
[[/oidc]]
[[^oidc]]
  await connection();
[[^grpc]]
  const { data } = await api()
    .GET('/ping')
    .catch(() => ({ data: undefined }));
[[/grpc]]
[[#grpc]]
  const data = await getPong();
[[/grpc]]
[[/oidc]]
  return (
    <section className="py-card" aria-labelledby="connection">
      <div className="heading">
        <h2 id="connection">Service connection</h2>
        {data ? (
          <span className="py-badge py-badge--positive">Connected</span>
        ) : (
          <span className="py-badge py-badge--danger">Unavailable</span>
        )}
      </div>
[[#oidc]]
      <p>Signed in as {session.user.email}</p>
[[/oidc]]
      <dl>
        <div>
          <dt>Request</dt>
          <dd>[[#grpc]]gRPC · Ping[[/grpc]][[^grpc]]GET /ping[[/grpc]]</dd>
        </div>
        {data && <div><dt>Response</dt><dd>{data.message}</dd></div>}
[[#postgres]]
        {data && <div><dt>Pings in PostgreSQL</dt><dd>{data.count.toString()}</dd></div>}
[[/postgres]]
      </dl>
      {!data && <p>Check that the service is running and the frontend can reach it. Then try again.</p>}
      <form className="action" method="get">
        <button className="py-button py-button--primary" type="submit">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 10a8 8 0 1 0-1.6 7M20 4v6h-6" />
          </svg>
          {data ? 'Check again' : 'Try again'}
        </button>
      </form>
    </section>
  );
}
