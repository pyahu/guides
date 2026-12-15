[[#oidc]]
import { headers } from 'next/headers';
import { readSession } from '@/session';
import { signIn } from './actions';
[[/oidc]]
[[^oidc]]
import { connection } from 'next/server';
[[/oidc]]
import { getPong } from '@/api/ping';
import type { PingResult } from '@/api/result';
import { Retry } from './retry';
import { Shell } from './shell';
import styles from './page.module.css';

const failures = {
  unauthorized: ['Authentication required', '[[#oidc]]Sign in again to check the connection.[[/oidc]][[^oidc]]Check the authentication settings on the service.[[/oidc]]'],
  forbidden: ['Access denied', 'Ask the service owner for permission to make this request.'],
  timeout: ['Timed out', 'The service did not respond within two seconds.'],
  unavailable: ['Unavailable', 'Check that the service is running and the frontend can reach it.'],
  invalid: ['Invalid response', 'Check that the service response matches the published contract.'],
};

// All credentials and service addresses stay on the server (Next.js guide, steps 1 and 4).
export default async function Home() {
[[#oidc]]
  const session = await readSession(await headers());
  if (session.status === 'signed-out' || session.status === 'unauthorized') {
    return <Login expired={session.status === 'unauthorized'} />;
  }
  if (session.status !== 'signed-in') {
    return (
      <Shell>
        <section className="py-card">
          <h2>{session.status === 'forbidden' ? 'Access denied' : 'Sign-in unavailable'}</h2>
          <p>We could not verify your account. Try again or contact your administrator.</p>
          <Retry connected={false} />
        </section>
      </Shell>
    );
  }
  const result = await getPong(session.accessToken);
  if (result.status === 'unauthorized') return <Login expired />;
  return <Status result={result} email={session.email} />;
}

function Login({ expired }: { expired: boolean }) {
  return (
    <Shell>
      <section className="py-card" aria-labelledby="access">
        <h2 id="access">{expired ? 'Sign in again' : 'Sign in to continue'}</h2>
        <p>{expired ? failures.unauthorized[1] : 'Use your account to check the connection to this service.'}</p>
        <form action={signIn} className={styles.action}>
          <button className="py-button py-button--primary" type="submit">
            Sign in
          </button>
        </form>
      </section>
    </Shell>
  );
[[/oidc]]
[[^oidc]]
  await connection();
  return <Status result={await getPong()} />;
[[/oidc]]
}

function Status({ result[[#oidc]], email[[/oidc]] }: { result: PingResult[[#oidc]]; email: string[[/oidc]] }) {
  const data = result.status === 'connected' ? result.data : null;
  const failure = result.status === 'connected' ? null : failures[result.status];
  return (
    <Shell>
      <section className="py-card" aria-labelledby="connection">
        <div className={styles.heading}>
          <h2 id="connection">Service connection</h2>
          {failure ? (
            <span className="py-badge py-badge--danger">{failure[0]}</span>
          ) : (
            <span className="py-badge py-badge--positive">Connected</span>
          )}
        </div>
[[#oidc]]
        <p>Signed in as {email}</p>
[[/oidc]]
        <dl>
          <div>
            <dt>Request</dt>
            <dd>[[#grpc]]gRPC · Ping[[/grpc]][[^grpc]]GET /ping[[/grpc]]</dd>
          </div>
          {data && (
            <div>
              <dt>Response</dt>
              <dd>{data.message}</dd>
            </div>
          )}
[[#postgres]]
          {data && (
            <div>
              <dt>Pings in PostgreSQL</dt>
              <dd>{data.count.toString()}</dd>
            </div>
          )}
[[/postgres]]
        </dl>
        {failure && <p>{failure[1]}</p>}
        <Retry connected={!!data} />
      </section>
    </Shell>
  );
}
