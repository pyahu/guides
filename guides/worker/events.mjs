import data from "../src/generated/guides.json" with { type: "json" };

const sites = new Map([
  // Stable dimensions keep the historical reports comparable across domain changes.
  ["https://guides.pyahu.io", "initializer"],
  ["https://tools.pyahu.io", "toolchain"],
  ["https://k8s.pyahu.io", "ocf"],
  ["https://pyahu.io", "home"],
  ["https://initializer.pyahu.io", "initializer"],
  ["https://toolchain.pyahu.io", "toolchain"],
  ["https://cli.pyahu.io", "cli"],
  ["https://ocf.pyahu.io", "ocf"],
]);
const general = new Set(["page_view", "github_clicked", "generator_clicked", "cli_clicked", "guides_clicked", "toolchain_clicked", "ocf_clicked"]);
const guideEvents = new Set(["guide_read_75", "guide_completed", "guide_helpful", "guide_unhelpful"]);
const guides = new Set(Object.keys(data.guides));

function valid(site, page, event) {
  if (page === "probe" && event === "check") return site === "initializer";
  const guide = site === "initializer" && guides.has(page);
  if (!guide && page !== "home" && page !== "docs") return false;
  if (general.has(event)) return true;
  if (guideEvents.has(event)) return guide;
  if (event === "code_copied") return site !== "home";
  return event === "install_command_copied" && (site === "cli" || site === "toolchain");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/events/v1/")) {
      // Old pages pin the original cross-origin script with subresource integrity.
      if (url.hostname === "initializer.pyahu.io" && url.pathname !== "/signals-v1.js") {
        url.hostname = "guides.pyahu.io";
        return Response.redirect(url, 308);
      }
      return env.ASSETS.fetch(request);
    }
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const origin = request.headers.get("Origin");
    const site = sites.get(origin);
    const fields = url.pathname.slice("/events/v1/".length).split("/");
    const [source, page, event] = fields;
    if (!site || source !== site || url.search) return new Response(null, { status: 403 });
    const headers = { "Access-Control-Allow-Origin": origin, "Cache-Control": "no-store", Vary: "Origin" };
    if (request.headers.get("DNT") === "1" || request.headers.get("Sec-GPC") === "1") {
      return new Response(null, { status: 403, headers });
    }
    if (fields.length !== 3 || !valid(site, page, event)) {
      return new Response(null, { status: 400, headers });
    }
    // A bodyless POST can still have an empty stream on the edge.
    if (request.body && !(await request.body.getReader().read()).done) {
      return new Response(null, { status: 400, headers });
    }
    env.EVENTS.writeDataPoint({ indexes: [site], blobs: [site, page, event] });
    return new Response(null, { status: 204, headers });
  },
};
