import type { APIRoute } from "astro";
import data from "../generated/guides.json";

// Use the same step titles and stable anchors as the table of contents in each guide.
export const GET: APIRoute = ({ site }) => {
  const lines = [
    "# Spring Boot production questions",
    "",
    `Baseline ${data.active}. Each question links to the step that answers it. Draft guides have no tested steps yet.`,
  ];
  for (const guide of Object.values(data.guides)) {
    const url = new URL(`/guides/${guide.id}`, site);
    lines.push("", `## ${guide.title}${guide.draft ? " (Draft)" : ""}`, "", `[Full guide in Markdown](${url}.md)`, "");
    for (const step of guide.contents) {
      const question = step.title.replace(/^\d+\. /, "").replace(/[[\]]/g, "\\$&");
      lines.push(`- [${question}](${url}/#${step.id})`);
    }
  }
  return new Response(lines.join("\n") + "\n", { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
};
