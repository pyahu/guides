import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import Portal from '../portal/src/app/layout';
import Orders from '../verticals/orders/web/src/app/layout';
import Billing from '../verticals/billing/web/src/app/layout';

it('renders the same initial theme on the root of every zone', () => {
  for (const Layout of [Portal, Orders, Billing]) {
    const html = renderToStaticMarkup(createElement(Layout, { children: 'Example' }));
    expect(html).toMatch(/<html\b[^>]*\bdata-py-theme="dark"/);
  }
});
