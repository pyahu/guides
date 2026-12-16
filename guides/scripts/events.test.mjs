import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/events.mjs";

const origin = "https://guides.pyahu.io";
function post(path, headers = {}, body, writeDataPoint = assert.fail) {
  const request = new Request(origin + "/events/v1/" + path, {
    method: "POST", body, headers: { Origin: origin, ...headers },
  });
  return worker.fetch(request, { EVENTS: { writeDataPoint } });
}

test("only fixed dimensions get a countable 204", async () => {
  const points = [];
  const save = point => points.push(point);
  const result = await post("initializer/testing/guide_helpful", {}, undefined, save);
  assert.equal(result.status, 204);
  const empty = await post("initializer/home/page_view", {}, new Uint8Array(), save);
  assert.equal(empty.status, 204);
  const cli = "https://cli.pyahu.io";
  const install = await post("cli/home/install_command_copied", { Origin: cli }, undefined, save);
  assert.equal(install.headers.get("Access-Control-Allow-Origin"), cli);
  assert.equal(install.status, 204);
  assert.deepEqual(points, [
    { indexes: ["initializer"], blobs: ["initializer", "testing", "guide_helpful"] },
    { indexes: ["initializer"], blobs: ["initializer", "home", "page_view"] },
    { indexes: ["cli"], blobs: ["cli", "home", "install_command_copied"] },
  ]);
});

test("the ingestion check writes only a dedicated diagnostic point", async () => {
  const points = [];
  const result = await post("initializer/probe/check", {}, undefined, point => points.push(point));
  assert.equal(result.status, 204);
  assert.deepEqual(points, [
    { indexes: ["initializer"], blobs: ["initializer", "probe", "check"] },
  ]);
  assert.equal((await post("initializer/probe/page_view")).status, 400);
  assert.equal((await post("cli/probe/check", { Origin: "https://cli.pyahu.io" })).status, 400);
});

test("reject arbitrary input and respect privacy preferences", async () => {
  for (const [path, headers, body] of [
    ["initializer/home/page_view", { Origin: origin + ".example.org" }],
    ["initializer/private/page_view"], ["initializer/home/guide_completed"],
    ["initializer/testing/guide_completed", { Origin: "https://cli.pyahu.io" }],
    ["initializer/testing/guide_helpful/extra"], ["initializer/testing/unknown"],
    ["initializer/home/page_view?foo=bar"], ["initializer/home/page_view", {}, "extra"],
    ["initializer/home/page_view", { DNT: "1" }], ["initializer/home/page_view", { "Sec-GPC": "1" }],
  ]) assert.notEqual((await post(path, headers, body)).status, 204);
});

test("ordinary asset requests keep the existing response", async () => {
  const asset = new Request(origin + "/guides/testing/");
  const result = await worker.fetch(asset, { ASSETS: { fetch: request => request } });
  assert.equal(result, asset);
});

test("old guide links preserve paths and queries, pinned assets stay fetchable", async () => {
  const request = new Request("https://initializer.pyahu.io/guides/security/?via=zip");
  const reply = await worker.fetch(request, {});
  assert.equal(reply.status, 308);
  assert.equal(reply.headers.get("location"), "https://guides.pyahu.io/guides/security/?via=zip");
  const env = { ASSETS: { fetch: request => new Response(request.url) } };
  for (const url of ["https://initializer.pyahu.io/signals-v1.js", "https://guides.pyahu.io/"]) {
    assert.equal(await (await worker.fetch(new Request(url), env)).text(), url);
  }
});

test("new sites keep the existing report dimensions without trusting mismatched origins", async () => {
  for (const [prefix, site] of [["guides", "initializer"], ["tools", "toolchain"], ["k8s", "ocf"]]) {
    const headers = { Origin: "https://" + prefix + ".pyahu.io" };
    const points = [];
    assert.equal((await post(site + "/home/page_view", headers, undefined, p => points.push(p))).status, 204);
    assert.deepEqual(points[0].blobs, [site, "home", "page_view"]);
    assert.equal((await post("cli/home/page_view", headers)).status, 403);
  }
});
