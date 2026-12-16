'use client';
import { useState } from 'react';
import { Button, Card, DataState, KeyValueList } from '@pyahu/react';
import { PermissionDenied } from '@pyahu/react/portal';
import Portal from './portal';

type Props = { name: string; protocol: string };
export default function Service({ name, protocol }: Props) {
  return (
    <Portal path={'/' + name}>{(pt, check) => <Ping name={name} protocol={protocol} pt={pt} check={check} />}</Portal>
  );
}

// The sample ping may increment a database counter. Run it only on an explicit action.
function Ping({ name, protocol, pt, check }: Props & { pt: boolean; check: () => void }) {
  const [result, setResult] = useState<'idle' | 'loading' | 'error' | 'denied' | { message: string; count?: string }>(
    'idle',
  );
  async function ping() {
    setResult('loading');
    try {
      const response = await fetch('/api/platform/services/' + name, {
        method: 'POST',
        headers: { 'X-Pyahu-Request': '1' },
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (response.status === 401) {
        setResult('idle');
        check();
      } else if (response.status === 403) setResult('denied');
      else if (response.ok) setResult(await response.json());
      else setResult('error');
    } catch {
      setResult('error');
    }
  }
  const action = (
    <Button onClick={ping} disabled={result === 'loading'}>
      {pt ? 'Testar serviço' : 'Test service'}
    </Button>
  );
  return (
    <Card>
      <h2>{pt ? 'Conexão com o serviço' : 'Service connection'}</h2>
      <p>
        {name} · {protocol}
      </p>
      <div aria-live="polite">
        {result === 'loading' && <DataState state="loading" title={pt ? 'Conectando…' : 'Connecting…'} />}
        {result === 'denied' && <PermissionDenied title={pt ? 'Acesso negado' : 'Access denied'} />}
        {result === 'error' && (
          <DataState
            state="error"
            title={pt ? 'Serviço indisponível' : 'Service unavailable'}
            description={pt ? 'Confira se o serviço está em execução.' : 'Check that the service is running.'}
          />
        )}
        {typeof result === 'object' && (
          <KeyValueList
            items={[
              { label: pt ? 'Resposta' : 'Response', value: result.message },
              ...(result.count === undefined ? [] : [{ label: pt ? 'Chamadas' : 'Calls', value: result.count }]),
            ]}
          />
        )}
      </div>
      {action}
    </Card>
  );
}
