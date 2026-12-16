'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { PermissionDenied } from '@pyahu/react/portal';
import { Badge, Button, Card, DataState } from '@pyahu/react';

import type { RecordLine, RecordEndpoint } from '@example/session-client/records';
type Props = {
  canExport: boolean;
  endpoint: RecordEndpoint;
  pt: boolean;
  open: boolean;
  onExpired: () => void;
  pending: string;
  done: string;
};
export function Records(props: Props) {
  const [attempt, retry] = useState(0);
  return <Load key={attempt} {...props} retry={() => retry(attempt + 1)} />;
}
function Load({ canExport, endpoint, pt, open, onExpired, pending, done, retry }: Props & { retry: () => void }) {
  const [data, setData] = useState<RecordLine[] | 'error' | 'denied'>();
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      try {
        const res = await fetch(endpoint, {
          cache: 'no-store',
          credentials: 'same-origin',
          redirect: 'error',
          signal: abort.signal,
        });
        if (abort.signal.aborted) return;
        if (res.status === 401) {
          onExpired();
          return;
        }
        if (res.status === 403) {
          setData('denied');
          return;
        }
        if (!res.ok) throw new Error();
        const rows: RecordLine[] = await res.json();
        if (!abort.signal.aborted) setData(rows);
      } catch {
        if (!abort.signal.aborted) setData('error');
      }
    }
    void load();
    return () => abort.abort();
  }, [endpoint, onExpired]);
  if (!data) return <DataState state="loading" title={pt ? 'Carregando…' : 'Loading…'} />;
  if (data === 'denied') return <PermissionDenied title={pt ? 'Acesso negado' : 'Access denied'} />;
  if (data === 'error')
    return (
      <DataState
        state="error"
        title={pt ? 'Serviço indisponível' : 'Service unavailable'}
        action={<Button onClick={retry}>{pt ? 'Tentar novamente' : 'Try again'}</Button>}
      />
    );
  const active = data.filter((row) => row.open);
  const rows = open ? active : data;
  const money = new Intl.NumberFormat(pt ? 'pt-BR' : 'en-IE', { style: 'currency', currency: 'EUR' });
  return (
    <Card className="records">
      <div className="filters">
        <nav aria-label={pt ? 'Filtrar' : 'Filter'}>
          <Link href="/" aria-current={!open ? 'page' : undefined}>
            {pt ? 'Todos' : 'All'} ({data.length})
          </Link>
          <Link href="/open" aria-current={open ? 'page' : undefined}>
            {pt ? 'Em aberto' : 'Open'} ({active.length})
          </Link>
        </nav>
        <strong>{money.format(rows.reduce((total, row) => total + row.amountCents, 0) / 100)}</strong>
      </div>
      {rows.length === 0 ? (
        <DataState state="empty" title={pt ? 'Nenhum resultado' : 'No results'} />
      ) : (
        <ul>
          {rows.map((row) => (
            <li key={row.reference}>
              <div>
                <strong>{pt ? row.pt : row.en}</strong>
                <small>{row.reference}</small>
              </div>
              <Badge tone={row.open ? 'warning' : 'positive'}>{row.open ? pending : done}</Badge>
              <span>{money.format(row.amountCents / 100)}</span>
            </li>
          ))}
        </ul>
      )}
      {canExport && (
        <a className="export" href={endpoint + '/export'} download>
          {pt ? 'Exportar todos em JSON' : 'Export all as JSON'}
        </a>
      )}
    </Card>
  );
}
