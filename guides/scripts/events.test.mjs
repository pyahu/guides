import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/events.mjs";

const origin = "https://initializer.pyahu.io";
async function post(body, extra = {}) {
  const writes = [];
  const request = new Request(origin + "/_events", {
    method: "POST", body,
    headers: { Origin: origin, "Content-Length": String(body.length), ...extra },
  });
  const result = await worker.fetch(request, { EVENTS: { writeDataPoint: point => writes.push(point) } });
  return { writes, result };
}

test("only fixed dimensions are written, never browser details", async () => {
  const { writes, result } = await post("testing:guide_helpful", { Referer: origin + "/?private", Cookie: "private" });
  assert.equal(result.status, 204);
  assert.deepEqual(writes, [{ indexes: ["initializer"], blobs: ["initializer", "testing", "guide_helpful"] }]);
  const cli = "https://cli.pyahu.io";
  const install = await post("home:install_command_copied", { Origin: cli });
  assert.equal(install.result.headers.get("Access-Control-Allow-Origin"), cli);
  assert.equal(install.writes.length, 1);
});

test("reject arbitrary input and respect privacy preferences", async () => {
  for (const [body, headers] of [
    ["home:page_view", { Origin: origin + ".example.org" }],
    ["private:page_view"], ["home:guide_completed"], ["testing:guide_completed", { Origin: "https://cli.pyahu.io" }],
    ["testing:guide_helpful:extra"], ["testing:unknown"], ["home:page_view", { "Content-Length": "999" }],
    ["home:page_view", { DNT: "1" }], ["home:page_view", { "Sec-GPC": "1" }],
  ]) assert.equal((await post(body, headers)).writes.length, 0);
});

test("ordinary asset requests keep the existing response", async () => {
  const asset = new Request(origin + "/guides/testing/");
  const result = await worker.fetch(asset, { ASSETS: { fetch: request => request } });
  assert.equal(result, asset);
});
