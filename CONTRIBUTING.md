# Contributing

Contributions are welcome from anyone: a bug report, a fix, a new rule, a test, a clearer README. This guide covers how to propose a change, how to set up the repository, and what a pull request needs before it can merge. [For maintainers](#for-maintainers) covers reviews, releases and the repository's rules.

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).

## Questions, bugs and ideas

[Open an issue](https://github.com/rivi-software/agentic-seo-check/issues/new/choose), after a look through the [existing ones](https://github.com/rivi-software/agentic-seo-check/issues?q=is%3Aissue).

- **A wrong finding.** A rule that fires on a page that is fine, or misses a real problem. Name the rule id, the version, and the URL or the smallest HTML that shows it. A false positive costs agents a fix nobody needed, so these get fixed first.
- **A bug.** Name how you ran it (the CLI, the MCP server on your machine or the hosted one and which client, the website, or the library), the version, the Node version, and what you expected and what happened instead. The hosted server and the website run the latest `main`: for them, give the date and time you saw it, in UTC.
- **A new rule or a feature.** Describe the problem first: what a search engine, an AI answer engine or a crawler does with the page, with a link to its documentation. Agreeing on it in the issue saves you a pull request that does not merge.
- **A question.** Open an issue too: a question often shows where the README falls short.
- **A task.** Docs, CI, tooling or a refactor that users of the tool do not notice: say what to change, why, and how to tell it is done.
- **Requests to your site from the hosted server.** Not an issue: [the page for site owners](https://agentic-seo.org/crawler) says how to recognise and block them, and where to report too many.
- **A vulnerability.** Never in a public issue: [SECURITY.md](SECURITY.md) says how to report one privately.

Issues and pull requests in this repository show up on [RIVI Open Source](https://github.com/orgs/rivi-software/projects/2), the project board for all of RIVI Software's public repositories.

### Labels

Each issue has a type: **Bug** (something does not do what the README says, or a rule is wrong), **Feature** (new behaviour, or a change users notice) or **Task** (a chore, refactor, docs, CI or tooling change users do not notice). Labels add the rest:

| Family | Values | Meaning |
| --- | --- | --- |
| Area | `area:rules`, `area:crawl`, `area:render`, `area:mcp`, `area:cli`, `area:skill` | Where the change lands: the page rules, crawl and site checks, rendering and Lighthouse, the MCP server, the command line, the agent skill |
| Topic | `false-positive`, `security`, `performance`, `documentation`, `breaking-change` | What else it is about. `breaking-change` needs a major release, and only a maintainer adds it |
| Triage | `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `duplicate`, `wontfix` | Where an issue stands. `needs-triage` waits for a maintainer, `needs-info` for its author; `ready-for-agent` is specified well enough for a coding agent, `ready-for-human` needs a person |
| Contributors | `good first issue`, `help wanted` | Ready for someone outside the team to take |

## Your pull request

A typo, a broken link, a clearer sentence, or a bug fix with a test can go straight to a pull request. Anything bigger starts with an issue: a new rule, a change to a rule's id, severity or threshold, a new option, tool or command, a change to the JSON an audit returns, or a new dependency. Wait for a maintainer to agree on the approach there before you write it. A coding agent opening a pull request files an issue first in every case, as [the template's rules for agents](.github/pull_request_template.md) say.

Issues labeled [`good first issue`](https://github.com/rivi-software/agentic-seo-check/labels/good%20first%20issue) or [`help wanted`](https://github.com/rivi-software/agentic-seo-check/labels/help%20wanted) are ready to take. Say in the issue that you are on it, so nobody else starts the same work.

### Setup

Node 24 (`.node-version`; 22.19 and later work too) and pnpm 12 (`packageManager` in `package.json`; `corepack enable` installs it). Fork the repository, then:

```bash
git clone https://github.com/<your-username>/agentic-seo-check.git
cd agentic-seo-check
pnpm install
pnpm run verify
```

`verify` runs what CI runs, in order: `format:check` (Oxfmt), `lint` (Oxlint), `check` (TypeScript over the sources, tests and configs), `test` (Vitest), `build`, `check:package`, which packs the package as npm would get it and checks its types, its entry point and both commands from the tarball, and `hosted:verify`, the hosted Workers' typecheck, their builds as a deploy makes them and their tests in workerd (`hosted/`). `pnpm run dev audit https://example.com` runs the CLI from source; `pnpm run mcp` starts the MCP server from source; `pnpm run hosted:dev` runs the hosted server and the website locally.

`--render` and `--lighthouse` need a Chromium: Google Chrome, or `pnpm run dev install-browser`. The test suite does not launch a browser.

The lint and format rules are [Ultracite](https://www.ultracite.ai)'s presets: `oxlint.config.ts` extends its `core`, `vitest` and `anti-slop` presets, and `oxfmt.config.ts` takes its formatting, leaving Markdown and JSON alone. `pnpm run fix` applies Oxlint's fixes, then Oxfmt, and three things run it for you: lefthook's pre-commit hook over the staged files (`lefthook.yml`, put into `.git/hooks` by `pnpm install`; `LEFTHOOK=0 git commit` skips it), Claude Code's hook over each file it writes (`.claude/settings.json`), and VS Code with the Oxc extension on save (`.vscode/`). `fix` holds back (`-A`) the fixes that would change what the code does, such as `unicorn/prefer-type-error`, which changes the class of a thrown error; `pnpm run lint` still reports those rules.

When a rule is wrong for one line, suppress that line and say why: `// oxlint-disable-next-line eslint/no-await-in-loop -- each redirect needs the Location of the one before`. A type assertion needs a `// SAFETY:` comment just before its statement that names what makes it hold. `eslint/sort-keys` is off: the order of an object's keys is the order of the JSON an audit prints.

### Making the change

Work on a branch in your fork. One pull request makes one change. Two unrelated fixes are two pull requests.

- Changed behaviour comes with a test (Vitest, in `test/`). A bug fix comes with a test that fails without the fix. A rule gets a case that fires and a case that does not: `test/fixtures/` has a good and a bad page, and `test/helpers/fixture-server.ts` serves a site for crawl tests.
- A rule's id, severity, message and recommendation are what agents act on. A new rule lives in the file of its category under `src/core/rules/` (or `site-rules.ts`, `render-rules.ts`, `performance-rules.ts`), has a `docs` link to the search engine's own documentation where one exists, and recommends a fix someone can make, not only names the problem. Renaming a rule id or removing one is a breaking change: agents and CI configurations name rules in `disableRules`.
- The JSON an audit returns has a `schemaVersion`. A field may be added; a field renamed, removed or changed in meaning is a breaking change.
- When what the tool does changes, the README changes with it, and the agent skill (`skills/seo-audit/SKILL.md`) when it changes how an agent should use the tool.
- A change users notice comes with a changeset. Run `pnpm changeset`, pick the bump (`patch` for a fix, `minor` for a feature, `major` for a breaking change), and write the line for the changelog, for the people who use the tool. Not sure of the bump? Say so in the pull request, and a maintainer settles it. A change only to tests, CI or the repository's own docs needs no changeset.
- A new runtime dependency ends up in every install, so it needs a maintainer's agreement in the issue first. pnpm runs a dependency's install script only when `pnpm-workspace.yaml` allows it, and takes no dependency from a git or tarball URL.
- `pnpm run verify` passes before you open the pull request.

### Opening the pull request

- **Title.** It follows [Conventional Commits](https://www.conventionalcommits.org), scoped to the area it changes: `fix(rules): …`, `feat(crawl): …`, `feat(mcp): …`, `chore(deps): …`. A change with no area of its own leaves the scope out: `docs: …`, `ci: …`. The scopes are `rules`, `fixes`, `crawl`, `render`, `lighthouse`, `report`, `cli`, `mcp`, `hosted`, `site`, `telemetry`, `skill`, `deps`, `ci` and `repo`. Keep it lowercase, without a full stop, and under 72 characters. Pull requests are squash-merged, and the title becomes the commit on `main`.
- **Description.** The [template](.github/pull_request_template.md) has the sections, and asks for a description that stands on its own in about 150 words: who is affected and what is wrong for them, with the issue it closes (`Closes #123`); what they now see or do differently; how you know it works, with the audit output before and after on a real page where that helps; what it means for a release; and the docs it changed. Its last sections are for an agent's work, and its closing comment holds the rules for agents.
- **Allow edits by maintainers.** Leave it checked. A maintainer can then push a small fix to your branch, such as a missing changeset, instead of asking you for it.
- **Draft.** Open the pull request as a draft if you want feedback before it is done.

### What happens next

1. **CI** runs `verify`, its tests on Node 22, 24 and 26, on [Depot CI](https://depot.dev/docs/ci/overview), and its `CI / verify` check must pass before the pull request can merge. Depot CI runs nothing for a pull request from a fork. Once a maintainer has read yours, they open it again from a branch of this repository, with your commits unchanged, link the new pull request on yours, and close yours. CI, review and the merge happen on the new one, and the merge credits you as co-author. To change something after that, push to your branch as before and say so on the new pull request.
2. **CLA.** On your first pull request, the CLA check asks you to accept the [Contributor License Agreement](CLA.md) (see [License](#license)).
3. **Review.** A maintainer reviews the pull request.
4. **Merge.** A maintainer squash-merges the pull request once the code owner ([`.github/CODEOWNERS`](.github/CODEOWNERS)) approves it, `CI / verify` passes and every author has signed the CLA.
5. **Release.** The next release publishes your changeset to npm (see [Changes and releases](#changes-and-releases)).

### License

The repository is [MIT](LICENSE) licensed. Before your first pull request can merge, you accept the [Contributor License Agreement](CLA.md), once for everything you contribute: you keep the copyright in your work, and you give RIVI Software a license to distribute it and to license the project, now and under a different license later. You also confirm that you have the right to submit it: it is your own work, or you say where it came from and under which license. If you contribute for your employer, check that they agree first.

The CLA check comments on your first pull request with the sentence to accept it with; comment that sentence on the pull request, and the `CLA` status turns green. Each author of the pull request's commits signs, so make your commits with an email your GitHub account has.

### AI tools

You may use AI tools to write an issue or a pull request, and you are its author all the same. Understand every line you submit, run `pnpm run verify` yourself, and say in the pull request what you checked. Fill in the template's Agent context: the tool, the model and the skills that ran. A maintainer may close a pull request that reads as unreviewed generated output, or a report that nobody can reproduce. [AGENTS.md](AGENTS.md) is the brief for coding agents working in this repository.

## For maintainers

### CI

[`.depot/workflows/ci.yml`](.depot/workflows/ci.yml) runs on [Depot CI](https://depot.dev/docs/ci/overview), on each pull request from a branch here and each push to `main`. One job runs the format check, the lint, the typecheck and `hosted:verify` on `.node-version`. One job per Node version runs the tests, the build and `check:package`. Depot CI reports each job to GitHub as a check from the Depot Code Access app, and `CI / verify` passes once they all have.

Its runs and logs are in Depot's dashboard, which a check's details link opens, not in the Actions tab: `gh run` does not see them.

```bash
depot ci run list --repo rivi-software/agentic-seo-check --pr <number>
depot ci logs <run-id> --job <checks|node|verify>
depot ci retry <run-id> --failed
```

The hosted Workers deploy from Depot CI: the `deploy` job of `.depot/workflows/ci.yml` runs Alchemy after each push to `main` whose checks pass, and [`.depot/workflows/preview.yml`](.depot/workflows/preview.yml) gives each pull request from a branch here, except Dependabot's and a fork's recreated as `fork/<number>`, a plan of what it changes in production and a preview of its own, destroyed when it closes ([hosted/README.md](hosted/README.md#previews)). No preview check is required. `.github/workflows/` keeps the workflows that Depot CI cannot run as they need, each with its reason in its header:

- `release.yml`: npm's trusted publishing takes the token of a GitHub-hosted runner.
- `rivi-bot.yml`: it answers comments through a reusable workflow in `rivi-software/tools`, which runs on GitHub Actions.
- `cla.yml`: it must run on a fork's pull request, which Depot CI does not ([CLA](#cla)).

GitHub's `workflows` permission keeps a token without it from changing `.github/workflows/`, but it does not guard `.depot/`. Depot CI runs `.depot/workflows/` as each branch has it. Read a change there as you would a change to `.github/workflows/`. Dependabot bumps an action in both directories in one pull request.

### Pull requests from forks

- **CI.** Depot CI runs nothing for a pull request from a fork ([its compatibility notes](https://depot.dev/docs/ci/compatibility#pull-request-workflows-triggered-from-forks)). A fork's pull request gets no `CI / verify`, so it cannot merge. Once you have read it, push its commits unchanged to a branch here, `fork/<number>`, open the pull request from that branch, and close the original with a link. The contributor stays the author of their commits and becomes co-author of the squash commit. [`.claude/skills/recreate-fork-pr/SKILL.md`](.claude/skills/recreate-fork-pr/SKILL.md) has the steps and the commands, for you or an agent.
- **Read it first.** On a branch here, the code runs in CI as this repository's code, `.depot/workflows/` included. CI's checks hold no secret, but they share Depot Cache with the runs on `main`, so nothing should run that nobody has read. The preview's jobs hold the Cloudflare deploy token and skip a `fork/` branch only because `.depot/workflows/preview.yml` says so: a change to `.depot/workflows/` can take the token. Step 2 of the skill lists the files to read hardest.
- **Secrets.** No workflow runs a fork's code with secrets.
- **Small fixes.** When a pull request lacks only a changeset or a Conventional Commits title, push the changeset to the branch or edit the title yourself. Don't send the contributor round again.

### CLA

[`.github/workflows/cla.yml`](.github/workflows/cla.yml) asks each author of a pull request's commits to accept [CLA.md](CLA.md), by commenting one sentence, and sets the commit status `CLA` on the head commit. It runs on `pull_request_target` and never checks out the pull request's code. Bots and anyone with write access here never sign. A signature is an entry in `signatures/cla.json` on the branch `cla-signatures`, with the account's id, the pull request and a link to the comment; the workflow creates the branch with the first signature. Commenting `recheck` runs it again, after a contributor links a commit's email to their account.

`CLA` is no required check in [`main.json`](#rulesets): Dependabot's runs get a read-only token and post no status. Check it before you merge a contributor's pull request. A recreated fork pull request keeps its commits, so it keeps the status the original got.

A new version of CLA.md changes `VERSION` in the workflow; signatures of the earlier version still cover what was contributed under it.

### RIVI Bot

[RIVI Bot](https://github.com/rivi-software/tools/tree/main/rivi-bot#readme) is an AI helper on this repository's pull requests and issues, through the reusable workflow in `rivi-software/tools`. [`.github/workflows/rivi-bot.yml`](.github/workflows/rivi-bot.yml) calls it, and [`.github/rivi-bot.yml`](.github/rivi-bot.yml), read from `main`, says what it does here. It runs on Claude.

It reviews no pull request (`review.enabled: false`); [cubic](#cubic) does. Someone with write access can ask it for the rest in a comment: `@rivi-bot describe`, `@rivi-bot triage`, or a question or a fix in plain words.

It needs the `ANTHROPIC_REVIEW_API_KEY` secret, and for RIVI Bot's own name the `AUTOMATION_APP_PRIVATE_KEY` secret of the RIVI Bot App.

### cubic

[cubic](https://cubic.dev) reviews every pull request, drafts included, and adds a summary to its description. [`cubic.yaml`](cubic.yaml), read from `main`, holds its settings and the rules it reviews against beside AGENTS.md; keep them in step. Fix each of its findings, or answer it with the reason it does not apply, as you would a person's. Its approval does not merge a pull request: the code owner's does.

### Changes and releases

A change users notice comes with a changeset ([Making the change](#making-the-change)).

On `main`, the release workflow ([`.github/workflows/release.yml`](.github/workflows/release.yml)) keeps a "Version packages" pull request open while changesets wait. It bumps `version` in `package.json`, which the CLI, the MCP server and the User-Agent read, and writes `CHANGELOG.md`. Merging it publishes the version to npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers) with provenance, tags it `v<version>` and makes a GitHub release. npm can take a few minutes to list the new version; a push to `main` in that time sees the tag and does not publish it again.

RIVI Bot opens and updates that pull request, and writes the tag and the GitHub release, with a token the workflow mints from the RIVI Bot App's private key (`AUTOMATION_APP_PRIVATE_KEY`). The App needs **Contents: write** and **Pull requests: write** here. Because the App pushes the commits, CI starts on the pull request by itself.

npm takes the publish only from this repository's `release.yml`: on npmjs.com, the package's **Settings → Trusted publishing** names GitHub Actions with organization `rivi-software`, repository `agentic-seo-check` and workflow `release.yml`, and **Publishing access** requires two-factor authentication and disallows tokens. 0.1.0 was published by hand, before the trusted publisher existed.

### Rulesets

GitHub enforces the repository's rulesets; [`.github/rulesets/`](.github/rulesets) holds them and is their source of truth.

- **`main.json`.** `main` changes only through pull requests, squashed, once the `CI / verify` check passes and the code owner approves. That check is CI's job that passes when the checks and every Node version passed, from the Depot Code Access app (integration id `219785`), so a check of the same name from elsewhere does not count. Nobody pushes to `main` directly, force-pushes or deletes it.
  - [`.github/CODEOWNERS`](.github/CODEOWNERS) makes `rikvisser-dev` the owner of every file, so every pull request needs their approval. A review by anyone else is advice.
  - `rikvisser-dev` can bypass the rules in a pull request only. GitHub does not let an author approve their own pull request, so they bypass the approval to merge their own. A bypass merges without waiting for any rule, `CI / verify` included, so wait for `CI / verify` first.
- **`release-tags.json`.** A release tag (`v*`) is created once and is never moved or deleted, because users pin to it.

To change a ruleset, edit its file in a pull request, then apply it:

```bash
gh api repos/rivi-software/agentic-seo-check/rulesets --jq '.[] | "\(.id) \(.name)"'
gh api -X PUT repos/rivi-software/agentic-seo-check/rulesets/<id> --input .github/rulesets/main.json
```

To add a new ruleset: `gh api -X POST repos/rivi-software/agentic-seo-check/rulesets --input .github/rulesets/<name>.json`.
