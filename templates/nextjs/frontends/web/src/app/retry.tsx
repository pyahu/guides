'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import styles from './page.module.css';

export function Retry({ connected }: { connected: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <form
      className={styles.action}
      method="get"
      onSubmit={(event) => {
        event.preventDefault();
        startTransition(() => router.refresh());
      }}
    >
      <button className="py-button py-button--primary" type="submit" disabled={pending} aria-live="polite">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M20 10a8 8 0 1 0-1.6 7M20 4v6h-6" />
        </svg>
        {pending ? 'Checking…' : connected ? 'Check again' : 'Try again'}
      </button>
    </form>
  );
}
