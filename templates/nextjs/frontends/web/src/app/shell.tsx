import type { ReactNode } from 'react';
import styles from './page.module.css';

export function Shell({ children }: { children: ReactNode }) {
  return (
    <main className={styles.main}>
      <div className={styles.identity}>
        <svg
          aria-hidden="true"
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" />
        </svg>
        Spring Boot <span aria-hidden="true">/</span> Next.js
      </div>
      <h1>[[name]]</h1>
      {children}
    </main>
  );
}
