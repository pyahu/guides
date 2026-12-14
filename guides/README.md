# Reading guide feedback

In Cloudflare Web Analytics, select `initializer.pyahu.io` and a week of complete days.
Group **page views** by path. Count articles under `/guides/<guide>/` separately from
the directory at `/guides/`. Exclude `/feedback/` when comparing site traffic with
weeks before the question was added.

The form after each guide opens a static thank-you page. For the testing guide,
compare `/feedback/testing/yes/` with `/feedback/testing/no/`. Use page views,
since the reader normally entered the site on another page. Report both counts.
The positive share is yes divided by yes plus no. With no responses, leave it undefined.
Check the optional emails for the step that helped or caused trouble.

These are signals from readers who chose to answer. A reload or direct visit can add
a view. A blocked beacon can hide one. Check sampling before comparing small counts.
The form sends no free text or identifier. Email opens the reader's mail client
and requires a separate send action.

After publishing, check for the Cloudflare beacon on a thank-you page using an
HTML request without executing scripts. Keep these pages out of the sitemap,
the search index and guide exports.
