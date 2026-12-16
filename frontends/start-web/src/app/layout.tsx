import '@fontsource-variable/space-grotesk';
import '@fontsource/ibm-plex-mono/400.css';
import '@pyahu/css/styles.css';
import './globals.css';
import Script from 'next/script';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';

// Cloudflare Web Analytics for start.pyahu.io, which Cloudflare does not proxy, so the snippet is ours. The same image
// runs in CI and on a laptop: only the public host loads the beacon, so those visits stay out of the numbers.
const webAnalytics = `if (location.hostname === 'start.pyahu.io') {
  const s = document.createElement('script');
  s.type = 'module';
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', '{"token": "7f13df705cc94355b0fb769e3d35966c"}');
  document.body.appendChild(s);
}`;

const title = 'Generate a Spring Boot service | Pyahu Initializer';
const description =
  'Generate a Spring Boot service that already follows the Pyahu Initializer guides: choose the database, the APIs and the local stack, then download.';

// Its own title, so search does not mix it up with the guides at initializer.pyahu.io. Every combination of options
// is the same page: the canonical drops the query.
export const metadata: Metadata = {
  metadataBase: new URL('https://start.pyahu.io'),
  title,
  description,
  icons: { icon: '/favicon.svg', apple: '/apple-touch-icon.png' },
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    url: '/',
    siteName: 'Pyahu Initializer',
    title,
    description,
    images: [{ url: '/og.png', width: 1200, height: 630, alt: 'Generate a Spring Boot service that follows the guides' }],
  },
  twitter: { card: 'summary_large_image' },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-py-theme="dark">
      <body>
        <header className="site-header">
          {/* The Pyahu mark goes to pyahu.io, the product's name to this page, as on every Pyahu Community site. */}
          <span className="brand">
            <a href="https://pyahu.io" aria-label="Pyahu Community">
              <img src="/logo.svg" alt="Pyahu" width="96" height="30" />
            </a>
            <span className="brand-divider" aria-hidden="true">/</span>
            <a className="brand-product" href="/" aria-label="Pyahu Initializer start">
              start
            </a>
          </span>
          <span className="badge" title="Usable and still changing; every combination is built and started by CI">
            Public preview
          </span>
          <nav aria-label="Primary navigation">
            <a href="https://initializer.pyahu.io/guides/">Guides</a>
            <a href="https://github.com/pyahu/initializer">GitHub</a>
          </nav>
        </header>
        {children}
        <Script id="web-analytics" strategy="afterInteractive">
          {webAnalytics}
        </Script>
      </body>
    </html>
  );
}
