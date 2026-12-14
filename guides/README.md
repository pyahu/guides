# Guide analytics

The static sites share `public/signals-v1.js`. They send a page category and an
event name in the path of a bodyless POST to `/events/v1/<site>/<page>/<event>`
on the Initializer site. The Worker checks the site against the origin, the page
against known guide slugs or categories and the action against the allowed set.
Only validated requests write a point to the private Analytics Engine dataset
`pyahu_product` and return 204. The index is the site. The three blobs are
site, page and action in that order. Sum `_sample_interval` by these fields,
excluding the probe. There is no public read endpoint.

The script respects Do Not Track and Global Privacy Control. It uses no cookies
or browser storage and sends no referrer, URL parameters, form values or copied
text. Other sites pin the script by its SHA-384 digest. Publish incompatible
changes at a new path and update consuming sites after verifying that asset.

## Interpreting the counts

One visible document contributes at most one of each action. Reloading starts
another view. A reader who follows a deep link straight to the checklist has
not necessarily read the whole guide. The progress events measure how much of
the article entered the viewport. They cannot establish that someone understood
it. A copied command does not prove installation.

Count the first Yes or No submission per view. Give both counts alongside the
positive share and leave the share undefined when there are no answers.
The email link opens a mail client and requires a separate send action.

The static thank-you pages still work without JavaScript. For older data,
Cloudflare Web Analytics page views under `/feedback/<guide>/yes/` and
`/feedback/<guide>/no/` are a rough historical proxy. Never add those views to
the new response counts. Exclude these pages from search and guide exports.

Run `npm test` for the event contract. After building, `npx wrangler dev --local`
serves both assets and the collector. Use a request with the allowed Origin
and path `/events/v1/initializer/probe/check` to test ingestion separately from reader
activity. The public endpoint accepts browser signals, so treat counts as
estimates. Anyone can reproduce a request and blockers may suppress it.
