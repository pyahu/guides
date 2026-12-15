import type { ReactNode } from 'react';
import './pyahu.css';
import './globals.css';

export const metadata = { title: '[[name]]' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-py-theme="auto">
      <body className="py-canvas">
        <main>
          <div className="identity">
            <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none"
              stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round">
              <path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5" />
            </svg>
            Spring Boot <span aria-hidden="true">/</span> Next.js
          </div>
          <h1>[[name]]</h1>
          {children}
        </main>
      </body>
    </html>
  );
}
