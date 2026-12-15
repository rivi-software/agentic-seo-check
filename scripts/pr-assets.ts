// Uploads screenshots and other evidence for a pull request to rivi-software/pr-assets-oss and
// prints the Markdown that shows them. The canonical copy lives in rivi-software/pr-assets-oss as
// scripts/pr-assets.ts; each source repository carries an identical copy, so change it there and
// copy it over. It needs Node 22.18 or later (it runs as TypeScript without a build) and gh,
// signed in with write access to the asset repository.
//
// Layout: assets/<owner>/<repo>/<branch>/<hash>-<file name>. Grouped by the branch the pull
// request comes from, so assets can go up before the pull request exists and the weekly cleanup in
// the asset repository can find them; named by their content, so uploading the same file again
// reuses it and two files of the same name never collide.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

export const DEFAULT_ASSET_REPO = "rivi-software/pr-assets-oss";

// The asset repository's one branch. Links name it rather than a commit, since the cleanup
// rewrites its history; a path never changes what it holds, since it carries the content's hash.
export const ASSET_BRANCH = "main";

// The folder in the asset repository that holds every source repository's assets.
export const ASSET_ROOT = "assets";

// GitHub's Contents API takes the file as base64 in a JSON body; keep each file well under it.
export const MAX_ASSET_BYTES = 25 * 1024 * 1024;

const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".avif",
  ".svg",
]);

const UNSAFE_SEGMENT = /[^\w.-]+/gu;
const EDGE_DASHES = /^-+|-+$/gu;
const HASH_LENGTH = 12;

const GITHUB_REMOTE =
  /github\.com[:/](?<owner>[^/]+)\/(?<name>[^/]+?)(?:\.git)?\/?$/u;

const MAX_ATTEMPTS = 3;
const MEGABYTE = 1024 * 1024;

/** A path segment GitHub and a Markdown URL both take as it is. */
export const safeSegment = (value: string): string =>
  value.replaceAll(UNSAFE_SEGMENT, "-").replaceAll(EDGE_DASHES, "") || "asset";

export const contentHash = (bytes: Uint8Array): string =>
  createHash("sha256").update(bytes).digest("hex").slice(0, HASH_LENGTH);

/** `owner/name` from an origin URL on GitHub, over HTTPS or SSH; undefined for anything else. */
export const repoFromRemote = (url: string): string | undefined => {
  const groups = GITHUB_REMOTE.exec(url.trim())?.groups;

  return groups ? `${groups.owner}/${groups.name}` : undefined;
};

/** `assets/<owner>/<repo>`: the folder that holds one source repository's assets. */
export const repoFolder = (sourceRepo: string): string =>
  [ASSET_ROOT, ...sourceRepo.split("/").map(safeSegment)].join("/");

/** `assets/<owner>/<repo>/<branch>`: the folder that holds one branch's assets. */
export const branchFolder = (sourceRepo: string, branch: string): string =>
  `${repoFolder(sourceRepo)}/${safeSegment(branch)}`;

export const assetPath = (options: {
  sourceRepo: string;
  branch: string;
  fileName: string;
  hash: string;
}): string => {
  const extension = path.extname(options.fileName).toLowerCase();

  const stem = safeSegment(
    path.basename(options.fileName, path.extname(options.fileName))
  );

  return `${branchFolder(options.sourceRepo, options.branch)}/${options.hash}-${stem}${extension}`;
};

/**
 * The `raw` address on the asset repository's branch. GitHub renders it in a pull request for
 * anyone who can read the asset repository: everyone when it is public, members when it is not.
 */
export const assetUrl = (assetRepo: string, filePath: string): string =>
  `https://github.com/${assetRepo}/raw/${ASSET_BRANCH}/${filePath.split("/").map(encodeURIComponent).join("/")}`;

export const isImage = (fileName: string): boolean =>
  IMAGE_EXTENSIONS.has(path.extname(fileName).toLowerCase());

const escapeAlt = (text: string): string =>
  text.replaceAll(/[[\]\\]/gu, "\\$&");

/** An image embeds; anything else (a video, a PDF, a trace) becomes a link to it. */
export const markdownFor = (options: {
  url: string;
  fileName: string;
  alt?: string | undefined;
}): string => {
  const label = escapeAlt(options.alt ?? path.basename(options.fileName));

  return isImage(options.fileName)
    ? `![${label}](${options.url})`
    : `[${label}](${options.url})`;
};

const HELP = `Usage: node scripts/pr-assets.ts <file>… [options]

Uploads each file to ${DEFAULT_ASSET_REPO} under this repository and branch, and prints one
Markdown line per file for a pull request body, review comment or issue: an image embeds, any
other file becomes a link. Uploading the same file again reuses the copy already there. The asset
repository is public: upload nothing a stranger should not see (secrets, private data, other
people's sites). A weekly job removes a branch's assets 30 days after its last pull request closed.

Options:
  --alt <text>      Alt text for the image (one file only); defaults to the file name
  --branch <name>   Branch to file the assets under; defaults to the current branch
  --source <owner/name>
                    Repository to file them under; defaults to the origin remote's
  --repo <owner/name>
                    Asset repository; defaults to $PR_ASSETS_REPO or ${DEFAULT_ASSET_REPO}
  -h, --help        Show this help`;

interface Result {
  ok: boolean;
  output: string;
}

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

/** Runs a command and returns its output, or what it printed to stderr when it failed. */
const run = (command: string, args: string[], input?: string): Result => {
  const result = spawnSync(command, args, {
    encoding: "utf-8",
    input,
    maxBuffer: MAX_ASSET_BYTES * 2,
  });

  const ok = result.status === 0;

  return {
    ok,
    output: (ok
      ? result.stdout
      : `${result.stderr}${result.error?.message ?? ""}`
    ).trim(),
  };
};

const runOrFail = (what: string, command: string, args: string[]): string => {
  const { ok, output } = run(command, args);

  return ok ? output : fail(`${what}: ${output}`);
};

/** Whether the asset repository's branch holds the file already, so a second upload reuses it. */
const exists = (repo: string, filePath: string): boolean => {
  const { ok, output } = run("gh", [
    "api",
    `repos/${repo}/contents/${filePath}?ref=${ASSET_BRANCH}`,
    "--jq",
    ".sha",
  ]);

  if (ok || output.includes("HTTP 404")) {
    return ok;
  }

  return fail(
    `Could not read ${repo} (is gh signed in with access to it?): ${output}`
  );
};

/** Adds the file to the asset repository's branch through the Contents API. */
const upload = (options: {
  repo: string;
  filePath: string;
  bytes: Buffer;
  source: string;
  branch: string;
}): void => {
  const body = JSON.stringify({
    branch: ASSET_BRANCH,
    content: options.bytes.toString("base64"),
    message: `Add ${options.filePath} for ${options.source}@${options.branch}`,
  });

  const args = [
    "api",
    "-X",
    "PUT",
    `repos/${options.repo}/contents/${options.filePath}`,
    "--input",
    "-",
    "--silent",
  ];

  let result = run("gh", args, body);

  // Another upload moved the asset repository's branch between GitHub's read and its write.
  for (
    let attempt = 1;
    attempt < MAX_ATTEMPTS && !result.ok && result.output.includes("HTTP 409");
    attempt += 1
  ) {
    result = run("gh", args, body);
  }

  if (!result.ok) {
    fail(
      `Could not upload ${options.filePath} to ${options.repo} (does gh's account have write access to it?): ${result.output}`
    );
  }
};

const main = () => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      alt: { type: "string" },
      branch: { type: "string" },
      help: { short: "h", type: "boolean" },
      repo: { type: "string" },
      source: { type: "string" },
    },
  });

  if (values.help) {
    console.log(HELP);

    return;
  }

  if (positionals.length === 0) {
    fail(HELP);
  }

  if (values.alt !== undefined && positionals.length > 1) {
    fail(
      "--alt takes one file; run once per image to give each its own alt text."
    );
  }

  const repo = values.repo ?? process.env.PR_ASSETS_REPO ?? DEFAULT_ASSET_REPO;

  const branch =
    values.branch ??
    runOrFail("Could not read the branch", "git", ["branch", "--show-current"]);

  if (!branch) {
    fail("No current branch (detached HEAD); name one with --branch.");
  }

  const remote = values.source
    ? undefined
    : runOrFail("No origin remote; name the repository with --source", "git", [
        "remote",
        "get-url",
        "origin",
      ]);

  const source =
    values.source ??
    repoFromRemote(remote ?? "") ??
    fail(
      `origin (${remote}) is not on GitHub; name the repository with --source.`
    );

  // Check every file before uploading any, so a bad argument leaves nothing half done.
  for (const file of positionals) {
    const size = statSync(file, { throwIfNoEntry: false })?.size;

    if (size === undefined) {
      fail(`No such file: ${file}`);
    } else if (size > MAX_ASSET_BYTES) {
      fail(
        `${file} is ${Math.ceil(size / MEGABYTE)} MB; the limit is ${MAX_ASSET_BYTES / MEGABYTE} MB.`
      );
    }
  }

  for (const file of positionals) {
    const bytes = readFileSync(file);

    const filePath = assetPath({
      branch,
      fileName: file,
      hash: contentHash(bytes),
      sourceRepo: source,
    });

    if (exists(repo, filePath)) {
      console.error(`Reusing ${repo}/${filePath}`);
    } else {
      console.error(`Uploading ${repo}/${filePath}`);
      upload({ branch, bytes, filePath, repo, source });
    }

    console.log(
      markdownFor({
        alt: values.alt,
        fileName: file,
        url: assetUrl(repo, filePath),
      })
    );
  }
};

// Run as a command; imported (by the asset repository's tests and cleanup), only export.
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main();
}
