'use client';

import { Shell } from './shell';

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <Shell>
      <section className="py-card" role="alert">
        <h2>Could not load this page</h2>
        <p>Something went wrong while loading the page. Please try again.</p>
        <button className="py-button py-button--primary" type="button" onClick={retry}>
          Try again
        </button>
      </section>
    </Shell>
  );
}
