import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@pyahu/css/styles.css';
import './globals.css';
import type { ReactNode } from 'react';

export const metadata = { title: 'Pyahu Portal', icons: { icon: '/favicon.svg' } };
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-py-theme="dark">
      <body className="py-canvas">{children}</body>
    </html>
  );
}
