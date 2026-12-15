import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import type { ReactNode } from 'react';
import './pyahu.css';
import './globals.css';

export const metadata = { title: '[[name]]' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-py-theme="auto">
      <body className="py-canvas">{children}</body>
    </html>
  );
}
