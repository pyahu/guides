'use client';
import { permits } from '@example/session-client/policy';
import Portal from '@example/platform-ui';
import { Records } from '@example/platform-ui/records';

export default function Invoices({ open }: { open: boolean }) {
  return (
    <Portal sample path={open ? '/billing/open' : '/billing'}>
      {(pt, check, session) => (
        <Records
          canExport={permits(session.access, 'billing', 'operate')}
          pt={pt}
          open={open}
          onExpired={check}
          endpoint="/api/platform/billing"
          pending={pt ? 'A vencer' : 'Due'}
          done={pt ? 'Pago' : 'Paid'}
        />
      )}
    </Portal>
  );
}
