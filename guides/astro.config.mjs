import sitemap from "@astrojs/sitemap";
import { defineConfig } from "astro/config";
import starlight from "@astrojs/starlight";
import starlightLlmsTxt from "starlight-llms-txt";
import { readFileSync } from "node:fs";

const site = "https://guides.pyahu.io";

// The parts and their guides, in the order of the guides index page. llms.txt links each guide to its Markdown
// copy (src/pages/guides/[slug].md.ts) and offers one file per part.
const parts = [];
for (const l of readFileSync(new URL("./src/content/docs/guides.mdx", import.meta.url), "utf8").split("\n")) {
  const part = l.match(/^## (Part \d+: .+)$/);
  if (part) parts.push({ label: part[1], links: [], slugs: [] });
  const guide = l.match(/^- \[[^\]]+\]\(\/guides\/([a-z0-9-]+)\/\)/);
  if (guide && parts.length) {
    parts.at(-1).links.push(l.replace(`(/guides/${guide[1]}/)`, `(${site}/guides/${guide[1]}.md)`));
    parts.at(-1).slugs.push(`guides/${guide[1]}`);
  }
}
const guideLinks = parts.flatMap((p) => [`**${p.label}**`, "", ...p.links, ""]);

// A guide with no tested step carries a Draft badge in the menu, from the same data its page shows.
const guideData = JSON.parse(readFileSync(new URL("./src/generated/guides.json", import.meta.url), "utf8")).guides;
const draftBadge = (item) =>
  item.slug?.startsWith("guides/") && guideData[item.slug.slice("guides/".length)]?.draft
    ? { ...item, badge: { text: "Draft", variant: "caution" } }
    : item;
const withDrafts = (groups) => groups.map((g) => (g.items ? { ...g, items: g.items.map(draftBadge) } : g));

export default defineConfig({
  site,
  integrations: [
    sitemap({ filter: url => !new URL(url).pathname.startsWith("/feedback/") }),
    starlight({
      title: "Pyahu Guides",
      description: "Practical guides to Spring Boot, Next.js, security and Kubernetes with tested examples from Pyahu Start.",
      // The site's card when a page is shared; Starlight already sets twitter:card to summary_large_image.
      head: [
        { tag: "script", attrs: { src: "/signals-v2.js", defer: true } },
        { tag: "meta", attrs: { property: "og:image", content: `${site}/og.png` } },
        { tag: "meta", attrs: { property: "og:image:width", content: "1200" } },
        { tag: "meta", attrs: { property: "og:image:height", content: "630" } },
        { tag: "meta", attrs: { property: "og:image:alt", content: "Pyahu Guides: engineering decisions, explained" } },
      ],
      logo: { src: "./src/assets/mark.svg", alt: "Pyahu Guides", replacesTitle: false },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/pyahu/initializer" }],
      // The header also links the hub of every Pyahu Community project's docs, as visible text.
      components: { SocialIcons: "./src/components/SocialIcons.astro", SiteTitle: "./src/components/SiteTitle.astro" },
      // Each guide page names its Markdown copy in the head.
      routeMiddleware: "./src/routeData.ts",
      customCss: ["./src/styles/starlight.css"],
      sidebar: withDrafts([
        { label: "Start here", items: [{ label: "The recommended path", slug: "start-here" }, { label: "All guides", slug: "guides" }, { label: "Quality assurance", slug: "quality" }, { label: "AI coding agents", slug: "agents" }] },
        {
          label: "1. Foundations",
          items: [
            { label: "Build and code quality", slug: "guides/build-quality" },
            { label: "Architecture", slug: "guides/architecture" },
            { label: "Architecture styles compared", slug: "guides/architecture-styles" },
            { label: "Testing a Spring Boot service", slug: "guides/testing" },
          ],
        },
        {
          label: "2. Build the service",
          items: [
            { label: "gRPC services", slug: "guides/grpc" },
            { label: "Protobuf contracts", slug: "guides/protobuf-contracts" },
            { label: "REST APIs, contract first", slug: "guides/rest-apis" },
            { label: "The database in production", slug: "guides/database" },
            { label: "JPA and jOOQ", slug: "guides/jpa-and-jooq" },
            { label: "HTTP clients and resilience", slug: "guides/http-clients" },
            { label: "Virtual threads and concurrency", slug: "guides/virtual-threads" },
          ],
        },
        {
          label: "3. Events and data",
          items: [
            { label: "Kafka with the outbox", slug: "guides/kafka" },
            { label: "RabbitMQ", slug: "guides/rabbitmq" },
            { label: "Caching with Valkey", slug: "guides/caching" },
          ],
        },
        {
          label: "4. Run in production",
          items: [
            { label: "The JVM in containers", slug: "guides/jvm-in-containers" },
            { label: "Configuration and secrets", slug: "guides/configuration" },
            { label: "Observability", slug: "guides/observability" },
          ],
        },
        {
          label: "5. Ship",
          items: [
            { label: "The container image and supply chain", slug: "guides/container-image" },
            { label: "CI pipelines", slug: "guides/ci-pipelines" },
            { label: "Deploying to Kubernetes", slug: "guides/kubernetes-deployment" },
            { label: "Kubernetes manifests", slug: "guides/kubernetes-manifests" },
          ],
        },
        {
          label: "6. Grow",
          items: [
            { label: "Local development", slug: "guides/local-development" },
            { label: "Monorepos with several services", slug: "guides/monorepo" },
          ],
        },
        {
          label: "7. Frontend",
          items: [
            { label: "Next.js next to the service", slug: "guides/nextjs" },
            { label: "gRPC behind a Next.js frontend", slug: "guides/grpc-frontend" },
            { label: "Build with the Pyahu Design System", slug: "guides/frontend-design-system" },
            { label: "One portal with Next.js applications", slug: "guides/frontend-portal" },
          ],
        },
        {
          label: "8. Security",
          items: [
            { label: "Sign in once with OIDC", slug: "guides/portal-authentication" },
            { label: "Manage application access in ZITADEL", slug: "guides/application-authorization" },
            { label: "Security hardening", slug: "guides/security" },
          ],
        },
        {
          label: "9. Kubernetes",
          items: [
            { label: "Shared services on an existing Kubernetes cluster", slug: "guides/cluster-services" },
            { label: "Gateway API with Envoy Gateway", slug: "guides/gateway-api" },
            { label: "GitOps delivery with Argo CD", slug: "guides/gitops-argocd" },
            { label: "OpenTelemetry and Grafana on Kubernetes", slug: "guides/cluster-observability" },
          ],
        },
        {
          label: "About",
          items: [
            { label: "Why it exists", slug: "why" },
            { label: "How we keep it current", slug: "maintenance" },
            { label: "Release notes", slug: "releases" },
            { label: "Reference docs", slug: "reference/docs" },
          ],
        },
      ]),
      plugins: [
        starlightLlmsTxt({
          details: [
            `- [The guides](${site}/guides/): Pyahu's production practices for Spring Boot, Java and Next.js in eight parts, one step per question.`,
            `- [Question index](${site}/questions.md): find the exact step for a production problem and the Markdown source of its guide.`,
            `- [Agent Skill](https://github.com/pyahu/initializer/tree/main/skills): the same guides as plain Markdown, one file per guide, with the full checklist.`,
            `- [Reference docs](${site}/reference/docs/): official documentation for the exact versions of the baseline.`,
            `- [Why it exists](${site}/why/): the problem it solves, why guides come first and why versions are pinned.`,
            `- [How we keep it current](${site}/maintenance/): how versions, advice and links stay up to date.`,
            `- [Release notes](${site}/releases/): what each baseline changed and the steps to upgrade a generated project.`,
            `- [AI coding agents](${site}/agents/): what a generated project gives Claude Code, Codex and other agents, what the guides changed in a first evaluation, and how to set it up.`,
            `- [Checklist](${site}/checklist.md): every checklist item with its ID (such as DB-03) and the step that explains it.`,
            "",
            "Each guide below links to its Markdown copy, so read only the guide a task needs. Each step is a",
            "`## N. question` heading. A guide marked Draft has no tested step yet: say so when you rely on it.",
            "",
            ...guideLinks,
            "The rest of Pyahu Community:",
            "",
            "- [Pyahu Community](https://pyahu.io/llms.txt): every project, which one fits which task and how they connect.",
            "- [Pyahu Tools](https://tools.pyahu.io/llms.txt): the development tools, by profile, managed with mise.",
            "- [Pyahu CLI](https://cli.pyahu.io/llms.txt): the local services a project declares in `pyahu.yaml`.",
            "- [Pyahu K8s](https://k8s.pyahu.io/llms.txt): shared services for an existing or new cluster.",
          ].join("\n"),
          customSets: parts.map((p) => ({ label: p.label, paths: p.slugs })),
          // Coverage notes are part of the advice, including in the compact export.
          minify: { details: false, note: false },
          pageSeparator: "\n\n<!-- page -->\n\n",
          customSelectors: { all: [".guide-feedback", ".guide-tools", ".dg-dialog", ".dg-hint", ".sl-anchor-link"] },
          promote: ["guides", "guides/**", "reference/**"],
        }),
      ],
    }),
  ],
});
