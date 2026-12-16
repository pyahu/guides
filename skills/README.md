# Skills

`pyahu-production-guides` is every guide of the site as plain Markdown, packaged as an
[Agent Skill](https://agentskills.io): an index (`SKILL.md`), one file per guide, the full checklist and the
release notes (`releases.md`). People can read it on GitHub and AI coding tools can load the one guide a task
needs.

`guidekit generate` writes it from the same sources as the site, so the two never drift. Do not edit it by
hand: change the guide and regenerate.

Each guide says which of its steps are tested here. Guides marked Draft in the index have no tested step yet.
To start a project that already follows the guides, use the generator at https://start.pyahu.io.

## What it is good for

- **Writing code:** ask your tool to configure the database pool, add an outbox or harden the pod. It reads
  the matching step and follows it, naming the guide and step behind each change.
- **Reviewing a service:** ask for a review against `checklist.md`. Every item comes back pass, fail or not
  applicable, with its ID (such as `DB-03`) and the step that explains it.
- **Upgrading a generated project:** ask your tool to bring the project to the current baseline. It reads
  `releases.md` from the baseline the project's `AGENTS.md` names, runs each step's check and applies only the
  steps the project still needs.
- **Agreeing on a team standard:** the checklist IDs give your team a shared vocabulary. Write exceptions down
  with their reason, such as "KUBE-07 not applicable: batch job, no traffic".

## Install

A project generated on https://start.pyahu.io already carries the skill of its baseline in
`.agents/skills/pyahu-production-guides/`, and its `AGENTS.md` points every tool to it. For any other project, copy
the folder in, so everyone on the team reads the same version:

```sh
git clone --depth 1 https://github.com/pyahu/initializer /tmp/pyahu-initializer
mkdir -p .agents/skills
cp -R /tmp/pyahu-initializer/skills/pyahu-production-guides .agents/skills/
```

Add `--branch <tag>` to take the guides of one release, such as the baseline your project follows. Then add a line
to the project's `AGENTS.md`, which every tool reads, so the guides are used even when a tool does not look for
skills on its own (a generated project's `AGENTS.md` shows one way to write it):

```md
Before changing an area, read its guide in `.agents/skills/pyahu-production-guides/` (`SKILL.md` is the index) and
follow the step that fits the task. Say so when its "When this is not for you" applies.
```

- **Codex and GitHub Copilot** find skills in `.agents/skills/`. Cursor and the other tools that read `AGENTS.md`
  follow the line above. Claude Code reads `AGENTS.md` through a `CLAUDE.md` that contains `@AGENTS.md`, or finds
  the skill as one when you copy it to `.claude/skills/` instead.
- **For yourself, in every project:** `~/.claude/skills/` for Claude Code, `~/.agents/skills/` for Codex.

To update, remove `/tmp/pyahu-initializer`, run the same commands again and replace the installed folder. The
changes show up in your diff like any other code review.

## Without installing anything

The site publishes the same Markdown for tools that read a URL:

- [llms.txt](https://guides.pyahu.io/llms.txt), the index, with a link to each guide's Markdown;
- each guide at its page's address with `.md`, such as
  [/guides/database.md](https://guides.pyahu.io/guides/database.md), and every guide page names it in a
  `<link rel="alternate" type="text/markdown">`;
- [checklist.md](https://guides.pyahu.io/checklist.md), every checklist item;
- one file per part of the guides, listed at the end of `llms.txt`, and
  [llms-full.txt](https://guides.pyahu.io/llms-full.txt) with every guide, too large for most context windows.

These copies follow `main`. A project generated on a baseline reads the guides of that baseline from the git tag,
for example `https://github.com/pyahu/initializer/tree/v0.1-b9/skills/pyahu-production-guides`.
