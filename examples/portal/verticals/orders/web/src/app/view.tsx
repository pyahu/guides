'use client';
import { permits } from '@example/session-client/policy';
import Portal from '@example/platform-ui';
import { Records } from '@example/platform-ui/records';

export default function Orders({ open }: { open: boolean }) {
  return (
    <Portal sample path={open ? '/orders/open' : '/orders'}>
      {(pt, check, session) => (
        <Records
          canExport={permits(session.access, 'orders', 'operate')}
          pt={pt}
          open={open}
          onExpired={check}
          endpoint="/api/platform/orders"
          pending={pt ? 'Em preparo' : 'Processing'}
          done={pt ? 'Entregue' : 'Delivered'}
        />
      )}
    </Portal>
  );
}
