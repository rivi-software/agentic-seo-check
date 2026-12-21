/**
 * A pull request's preview: both Workers in a stage of its own, `pr-<number>`, deployed with
 * Alchemy (alchemy.run.ts) on workers.dev, with databases, a bucket and a namespace of their own,
 * and destroyed whole when the pull request closes. Depot CI runs it (.depot/workflows/preview.yml);
 * it holds the deploy's API token and GitHub's token for the comment, and nothing else.
 *
 *   node hosted/scripts/preview.ts deploy <number>    deploy or update the preview
 *   node hosted/scripts/preview.ts destroy <number>   delete it
 *
 * The variables and secrets are the ones a local run has (.dev.vars): Cloudflare's Turnstile test
 * keys, the RFC 9421 test key, made-up share keys and the analytics off, so a preview signs nothing
 * anyone trusts and sends nothing to PostHog, and alchemy.run.ts binds no Email Service, so it mails
 * nobody. The Durable Object stays in the EU, as production's.
 * With GITHUB_TOKEN and GITHUB_REPOSITORY set, it keeps one comment on the pull request with the
 * preview's addresses, and writes them to the job's summary.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv, stripVTControlCharacters } from "node:util";

const hosted = fileURLToPath(new URL("../", import.meta.url));

/** Marks the comment this script keeps, so each run edits it rather than adding one. */
const MARKER = "<!-- agentic-seo-check-preview -->";

const [action, number] = process.argv.slice(2);

if (
  (action !== "deploy" && action !== "destroy") ||
  !/^\d+$/u.test(number ?? "")
) {
  throw new Error(
    "Usage: node hosted/scripts/preview.ts <deploy|destroy> <pull request number>"
  );
}

const stage = `pr-${number}`;

/** .dev.vars, with the Durable Object back in the EU: unlike workerd, Cloudflare has jurisdictions. */
const previewEnv = (): NodeJS.Dict<string> => ({
  ...parseEnv(readFileSync(new URL("../.dev.vars", import.meta.url), "utf-8")),
  STATE_JURISDICTION: "eu",
});

/** Runs Alchemy on the stage, printing its output as it comes, and answers with that output. */
const alchemy = async (args: string[]): Promise<string> => {
  // pnpm puts node_modules/.bin on the PATH of the scripts it runs.
  const child = spawn(
    "alchemy",
    [...args, "--stage", stage, "--yes", "--no-input"],
    {
      cwd: hosted,
      env: {
        ...process.env,
        ...previewEnv(),
        NO_COLOR: "1",
        FORCE_COLOR: "0",
      },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );

  const exited = once(child, "close");
  let output = "";

  for await (const chunk of child.stdout) {
    process.stdout.write(chunk);
    output += String(chunk);
  }

  const [code] = await exited;

  if (code !== 0) {
    throw new Error(`alchemy ${args.join(" ")} exited with ${String(code)}`);
  }

  return stripVTControlCharacters(output);
};

/**
 * The stack's outputs, `{ server, site }` (alchemy.run.ts), as Alchemy prints them after a deploy:
 * Node's inspection of the object, the one place it gives them.
 */
const outputUrl = (
  output: string,
  key: "server" | "site"
): string | undefined =>
  new RegExp(`\\b${key}: '(https://[^'\\s]+)'`, "u").exec(output)?.[1];

const github = async (
  path: string,
  init: RequestInit = {}
): Promise<Response> => {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      "content-type": "application/json",
      "user-agent": "agentic-seo-check-preview",
      "x-github-api-version": "2022-11-28",
    },
  });

  if (!response.ok) {
    throw new Error(
      `GitHub answered ${response.status} to ${init.method ?? "GET"} ${path}`
    );
  }

  return response;
};

/** Writes the comment, or edits the one an earlier run wrote. */
const comment = async (body: string): Promise<void> => {
  const repository = process.env.GITHUB_REPOSITORY;

  if (!(process.env.GITHUB_TOKEN && repository)) {
    return;
  }

  const listed = await github(
    `/repos/${repository}/issues/${number}/comments?per_page=100`
  );

  // SAFETY: GitHub's list of an issue's comments is an array of objects with a numeric id and the
  // body as a string; a comment without one only fails the marker's match.
  const comments = (await listed.json()) as { id: number; body?: string }[];

  const existing = comments.find((each) => each.body?.startsWith(MARKER));
  const payload = JSON.stringify({ body: `${MARKER}\n${body}` });

  await (existing
    ? github(`/repos/${repository}/issues/comments/${existing.id}`, {
        method: "PATCH",
        body: payload,
      })
    : github(`/repos/${repository}/issues/${number}/comments`, {
        method: "POST",
        body: payload,
      }));
};

const summary = (markdown: string): void => {
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${markdown}\n`);
  }
};

/** The comment after a deploy, with the addresses from its output. */
const deployed = (output: string): string => {
  const site = outputUrl(output, "site");
  const server = outputUrl(output, "server");
  const commit = process.env.PREVIEW_SHA?.slice(0, 7);

  return [
    `### Preview${commit ? ` of ${commit}` : ""}`,
    "",
    `- The website: ${site ?? "not in Alchemy's output; see the job's log"}`,
    `- The MCP server: ${server ? `${server}/mcp` : "not in Alchemy's output; see the job's log"}`,
    "",
    `Both run in the Alchemy stage \`${stage}\`, with data of their own, Cloudflare's test keys, and the analytics and email off; the premium server answers a request with the header \`x-agentic-seo-premium: 1\`. The stage is destroyed when this pull request closes.`,
  ].join("\n");
};

/** Destroys the stage, and answers with the comment that says so. */
const destroyed = async (): Promise<string> => {
  await alchemy(["destroy"]);

  return `### Preview\n\nThe Alchemy stage \`${stage}\` was destroyed when this pull request closed.`;
};

const body =
  action === "deploy" ? deployed(await alchemy(["deploy"])) : await destroyed();

summary(body);

await comment(body);
