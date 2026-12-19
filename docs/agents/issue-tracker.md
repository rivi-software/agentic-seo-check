# Issue tracker: Linear

Issues and specs for this repo's engineering skills (`to-tickets`, `triage`, `to-spec`, `wayfinder` and the like) live in Linear, in the RIVI Software workspace, team **Agentic SEO Check** (key `AGE`, a sub-team of OSS). Use the `linear-rivi` MCP server's tools, not `linear-arakun`, which is another workspace.

GitHub Issues on `rivi-software/agentic-seo-check` stay the public tracker: users file bugs and wrong findings there, AGENTS.md refers to them as `issue #N`, and the `open-issue` skill files one from the issue forms before a pull request that has none. Do not move or copy issues between the two unless the user asks.

## Conventions

- **Create an issue**: `save_issue` with `team: "AGE"`, a `title` and a Markdown `description`. Search with `list_issues` (`team: "AGE"`, `query`) first, to avoid a duplicate. Put long agent detail (plans, file lists, logs) in a collapsible `>>> Agent notes` section at the end.
- **Read an issue**: `get_issue` with the identifier (`AGE-123`), then `list_comments` for its discussion.
- **List issues**: `list_issues` with `team: "AGE"` and `label`, `state` or `assignee` filters; follow `cursor` while `hasNextPage` is true. In a terminal, `arakun linear list --team AGE` gives one line per issue.
- **Sub-issue**: `save_issue` with `parentId` set to the parent's identifier.
- **Blocking**: Linear's native relations: `save_issue` with `blockedBy: ["AGE-12"]` on the blocked issue. A ticket is unblocked when every blocker is in a completed or canceled state.
- **Comment**: `save_comment` with the issue id and a `body`, or `arakun linear comment AGE-123 "..."`.
- **Apply / remove labels**: `save_issue` with `addLabels` / `removeLabels` (never `labels`, which replaces the whole set). The triage labels are in `docs/agents/triage-labels.md`.
- **States**: the team's workflow is Backlog, Todo, In Progress, In Review, Done, Canceled, Duplicate. Move one with `save_issue` (`state`) or `arakun linear state AGE-123 "In Progress"`.
- **Close**: comment with the reason, then move the issue to `Done`, or to `Canceled` for one that will not be done (with the `wontfix` label), or `Duplicate`.
- **Assign**: `assignee: "me"` in `save_issue`, or `arakun linear assign AGE-123 me`.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Pull requests live on GitHub; `/triage` reads this flag and leaves them out.)_

## When a skill says "publish to the issue tracker"

Create a Linear issue in team `AGE`.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: one `AGE` issue labelled `wayfinder:map` (create the label in the team on first use), holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: a sub-issue of the map (`parentId`), labelled `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, it is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: `list_issues` with `parentId` set to the map, unassigned and not completed; drop any with an open blocker; the first in the map's order wins.
- **Claim**: assign the ticket to `me`, the session's first write.
- **Resolve**: comment the answer, move the ticket to `Done`, then add a context pointer (gist + link) under the map's `## Decisions so far` heading.
