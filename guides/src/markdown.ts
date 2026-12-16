import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// The Agent Skill's Markdown, served on the site for AI tools that read a URL. guidekit generates it from the same
// source as the pages, and its relative links (guides/<slug>.md, ../checklist.md) resolve on the site as they do in
// the skill folder.
export const skillDir = resolve(process.cwd(), "../skills/pyahu-production-guides");

const index =
  "> Pyahu Guides: https://guides.pyahu.io/llms.txt. " +
  "Every Pyahu Community project: https://pyahu.io/llms.txt.\n\n";

export function skillMarkdown(file: string): Response {
  const text = readFileSync(resolve(skillDir, file), "utf8").replace(/^<!--[^\n]*-->\n\n/, "");
  return new Response(index + text, { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
}
