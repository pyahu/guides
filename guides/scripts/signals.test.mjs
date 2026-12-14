import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";

const source = readFileSync(new URL("../public/signals-v1.js", import.meta.url), "utf8");

function visit(hostname = "initializer.pyahu.io", navigator = {}) {
  const calls = [];
  const handlers = {};
  const on = (name, handler) => { handlers[name] = handler; };
  let top = 0;
  const article = { getBoundingClientRect: () => ({ top }) };
  const feedback = { addEventListener: on, getBoundingClientRect: () => ({ top: top + 10000 }) };
  const document = {
    addEventListener: on, visibilityState: "visible", querySelectorAll: () => [],
    querySelector: selector => selector === "#feedback" ? feedback : article,
  };
  runInNewContext(source, {
    navigator, document, window: {}, location: { hostname, pathname: "/guides/testing/", search: "?private" },
    innerHeight: 1000, addEventListener: on, requestAnimationFrame: fn => fn(),
    fetch: async (url, options) => {
      calls.push({ url, options });
    },
  });
  return { calls, handlers, document, scroll: y => { top = -y; handlers.scroll(); } };
}

test("deep links, repeated scrolls and a hidden tab do not inflate coverage", () => {
  const { scroll, calls, document } = visit();
  scroll(9200);
  document.visibilityState = "hidden";
  for (let y = 0; y < 10000; y += 500) scroll(y);
  assert.equal(calls.length, 1);
  document.visibilityState = "visible";
  for (let y = 0; y < 10000; y += 500) scroll(y);
  scroll(9200);
  assert.deepEqual(calls.map(c => c.url.split("/").pop()), ["page_view", "guide_read_75", "guide_completed"]);
});

test("feedback and outbound actions are counted once and strip query strings", () => {
  const { handlers, calls } = visit();
  for (const answer of ["no", "yes"]) {
    handlers.submit({ isTrusted: true, submitter: { formAction: "/feedback/testing/" + answer + "/" } });
    handlers.click({ isTrusted: true, button: 0, target: { closest: () => new URL("https://start.pyahu.io/?private") } });
  }
  assert.deepEqual(calls.map(c => c.url.split("/").pop()), ["page_view", "guide_unhelpful", "generator_clicked"]);
  for (const { url, options } of calls) {
    assert.match(url, /^https:\/\/initializer\.pyahu\.io\/events\/v1\/initializer\/testing\/[a-z_]+$/);
    assert.equal(options.body, undefined);
    assert.equal(options.credentials, "omit");
    assert.equal(options.referrerPolicy, "no-referrer");
  }
});

test("skip local previews, DNT and GPC", () => {
  assert.equal(visit("localhost").calls.length, 0);
  assert.equal(visit(undefined, { doNotTrack: "1" }).calls.length, 0);
  assert.equal(visit(undefined, { globalPrivacyControl: true }).calls.length, 0);
});
