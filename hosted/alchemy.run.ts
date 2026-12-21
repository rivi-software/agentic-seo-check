/**
 * The hosted server and the website as Alchemy deploys them (https://alchemy.run): the MCP
 * server's Worker, `agentic-seo-check-mcp` (src/index.ts), the website's, `agentic-seo-check-site`
 * (the Next.js app in site/, which Alchemy builds with OpenNext), the D1 databases with their
 * migrations, and the bindings to the bucket, the KV namespace and the dataset. What the two
 * Workers are is plain data in workers.config.ts; this file only maps it to Alchemy's resources.
 *
 *   pnpm run hosted:deploy   alchemy deploy --stage prod, from Depot CI on each push to main
 *   pnpm run hosted:plan     what a deploy would change, without changing it
 *   pnpm run hosted:dev      both Workers locally, in workerd, with local data
 *   pnpm run hosted:preview  a pull request's own stage, `pr-<number>`, from Depot CI
 *
 * Production is the stage `prod` only: it alone names the live resources, so no other stage can
 * adopt them, and every resource that holds data is protected, so a plan that would replace or
 * delete one fails. The bucket and the KV namespace are looked up, never managed: a deploy binds
 * them and leaves their lifecycle rules and settings as they are. Any other stage, `alchemy dev`'s
 * and a pull request's preview included, makes resources of its own, answers on workers.dev rather
 * than a hostname, writes a dataset and counts rate limits apart from production's, and can be
 * destroyed whole.
 */
import { fileURLToPath } from "node:url";

import * as Cloudflare from "@alchemy.run/cloudflare";
import * as Alchemy from "alchemy";
import { Build } from "alchemy/Command";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import type * as Redacted from "effect/Redacted";

import { defines } from "./scripts/defines.ts";
import {
  ACCOUNTS_FROM,
  CRAWLS_WORKFLOW,
  DAILY_CRON,
  HOST,
  LOCAL_VARS,
  RATE_LIMIT_PERIOD,
  RATE_LIMITS,
  RESOURCES,
  RUNTIME,
  SERVER_DOMAINS,
  SERVER_NAME,
  SERVER_ROUTE_PATHS,
  SERVER_SECRETS,
  SERVER_VARS,
  SITE_DOMAINS,
  SITE_NAME,
  SITE_RATE_LIMITS,
  SITE_SECRETS,
  SITE_VARS,
  STATE_CLASS,
} from "./workers.config.ts";
import type { RateLimitSpec } from "./workers.config.ts";

/** The only stage that deploys to agentic-seo.org. */
const PRODUCTION = "prod";

/** The Email Service binding, which a preview leaves out. */
interface Mail {
  EMAIL?: ReturnType<typeof Cloudflare.Email.SendEmail>;
}

/** A pull request's preview stage, `pr-<number>` (scripts/preview.ts). */
const PREVIEW_STAGE = /^pr-(?<number>\d+)$/u;

/**
 * Added to each rate limit's namespace id outside production, times one more than the pull
 * request's number in a preview, so neither a preview nor a local run counts against the live
 * limits or another preview's (a namespace's counters are the account's, whichever Worker binds
 * it). The ids in workers.config.ts lie within one offset of each other, so no two stages meet.
 */
const PREVIEW_NAMESPACE_OFFSET = 10_000;

/** The number a stage's rate limit namespaces are offset by: none in production. */
const namespaceOffset = (stage: string): number => {
  if (stage === PRODUCTION) {
    return 0;
  }

  const pullRequest = PREVIEW_STAGE.exec(stage)?.groups?.number;

  return PREVIEW_NAMESPACE_OFFSET * (1 + Number(pullRequest ?? 0));
};

const path = (relative: string): string =>
  fileURLToPath(new URL(relative, import.meta.url));

/** The module the packages behind rendering and Lighthouse resolve to (src/unavailable.ts). */
const UNAVAILABLE = path("src/unavailable.ts");

/** The settings of both Workers that are no binding. */
const runtime = {
  compatibility: {
    date: RUNTIME.compatibilityDate,
    flags: RUNTIME.compatibilityFlags,
  },
  limits: { cpuMs: RUNTIME.cpuMs },
  // Smart Placement runs the fetch handler where its requests finish fastest rather than beside the
  // caller: the Durable Object, D1 databases and R2 bucket are all in the EU. It moves no RPC,
  // cron, Workflow or static asset. A rate limit, counted per location, counts where the Worker
  // runs.
  placement: { mode: "smart" as const },
  // Errors only, as the Worker logs them: no invocation logs, which carry request details. Traces
  // stay off (issue #208): the span of every outgoing fetch keeps url.full, url.path and
  // server.address, so a trace would hold the audited page's address and hostname, and no setting
  // drops them (redactQueryString takes out the query only). Off is stated, not left out, because
  // Cloudflare plans to turn traces on wherever observability is enabled.
  observability: {
    enabled: true,
    redactQueryString: true,
    logs: { enabled: true, invocationLogs: false },
    traces: { enabled: false },
  },
};

/**
 * A Worker's variables: production's from workers.config.ts as they are, whatever the environment
 * of the deploy holds, and in any other stage the ones a local run replaces (LOCAL_VARS) from the
 * environment when it sets them, which `alchemy dev --env-file .dev.vars` does. A string stays a
 * plain text variable, anything else a JSON one.
 */
const variables = Effect.fn(function* variables<
  Vars extends Record<string, unknown>,
>(vars: Vars, production: boolean) {
  const local: Record<string, string> = {};

  if (production) {
    return vars;
  }

  for (const name of LOCAL_VARS) {
    if (name in vars) {
      local[name] = yield* Config.String(name).pipe(
        Config.withDefault(String(vars[name]))
      );
    }
  }

  return { ...vars, ...local };
});

/**
 * A Worker's secrets in a stage other than production, from the environment (`alchemy dev
 * --env-file .dev.vars`): one that is not set is left out, and the feature it guards stays off, as
 * a local run without Dodo Payments' test keys has no Subscribe. Production declares none: its
 * secrets are set on each Worker apart (`pnpm run hosted:secret`, hosted/README.md), so no CI job
 * ever holds them, and a deploy leaves a secret it did not upload as it is.
 */
const localSecrets = Effect.fn(function* localSecrets<Name extends string>(
  names: readonly Name[],
  production: boolean
) {
  const values: Partial<Record<Name, Redacted.Redacted>> = {};

  if (production) {
    return values;
  }

  for (const name of names) {
    const value = yield* Config.option(Config.Redacted(name));

    if (Option.isSome(value)) {
      values[name] = value.value;
    }
  }

  return values;
});

/** A Worker's rate limits, which Cloudflare binds by namespace: there is nothing to create. */
const rateLimits = (limits: Record<string, RateLimitSpec>, offset: number) =>
  Object.fromEntries(
    Object.entries(limits).map(([name, { namespaceId, limit }]) => [
      name,
      Cloudflare.RateLimit(name, {
        namespaceId: String(Number(namespaceId) + offset),
        simple: { limit, period: RATE_LIMIT_PERIOD },
      }),
    ])
  );

/**
 * The files whose change rebuilds the website: its own, the Worker's code in src/ and the package's
 * in ../src/ that it imports, and what writes its fixed files. Alchemy hashes only the files under
 * site/ by default, and the app imports far beyond them.
 */
const SITE_INPUTS = {
  include: [
    "**/*",
    "../src/**",
    "../scripts/**",
    "../assets/**",
    "../workers.config.ts",
    "../../src/**",
    "../../package.json",
  ],
  exclude: [".next/**", ".open-next/**", "public/**", "node_modules/**"],
  lockfile: true,
};

export default Alchemy.Stack(
  "agentic-seo-check",
  { providers: Cloudflare.providers(), state: Cloudflare.state() },
  Effect.gen(function* deploy() {
    const { stage } = yield* Alchemy.Stack;
    const production = stage === PRODUCTION;

    /** Production's name for a resource, or none, so another stage makes one of its own. */
    const named = <T>(value: T): T | undefined =>
      production ? value : undefined;

    /** Keeps production's data: a plan that would replace or delete the resource fails. */
    const keep = Alchemy.RemovalPolicy.protect(production);

    // Production answers on its hostnames only, with no workers.dev address and no preview URLs;
    // any other stage has no hostname, so a preview answers on workers.dev, the address its pull
    // request's comment gives (scripts/preview.ts).
    const workersDev = !production;

    // A preview is public on workers.dev, and its Turnstile test key passes every check, so it
    // binds no Email Service: the sign-in and the waitlist stay off rather than mail any address.
    // A local run keeps the binding, which keeps each email instead of sending it.
    const preview = PREVIEW_STAGE.test(stage);

    // The resources that hold data (workers.config.ts). The databases are managed, so each deploy
    // applies their migrations before a Worker that binds them deploys; the first deploy of the
    // live ones adopts them by name and takes over the history Wrangler kept. The bucket and the
    // KV namespace are only bound in production: a deploy never changes their settings, the
    // bucket's lifecycle rules among them.
    const ACCOUNTS = yield* Cloudflare.D1.Database("Accounts", {
      name: named(RESOURCES.ACCOUNTS.name),
      jurisdiction: RESOURCES.ACCOUNTS.jurisdiction,
      migrations: path(RESOURCES.ACCOUNTS.migrations),
    }).pipe(keep);

    const WAITLIST = yield* Cloudflare.D1.Database("Waitlist", {
      name: named(RESOURCES.WAITLIST.name),
      jurisdiction: RESOURCES.WAITLIST.jurisdiction,
      migrations: path(RESOURCES.WAITLIST.migrations),
    }).pipe(keep);

    // Outside production the bucket's reports are a preview's, so destroying the stage empties it.
    const SHARED_REPORTS = production
      ? Cloudflare.R2.Bucket.lookup(RESOURCES.SHARED_REPORTS)
      : yield* Cloudflare.R2.Bucket("SharedReports", {
          jurisdiction: RESOURCES.SHARED_REPORTS.jurisdiction,
          forceDestroy: true,
        });

    const OAUTH_KV = production
      ? Cloudflare.KV.Namespace.lookup({ namespaceId: RESOURCES.OAUTH_KV.id })
      : yield* Cloudflare.KV.Namespace("OAuthKv");

    const shared = {
      ...rateLimits(RATE_LIMITS, namespaceOffset(stage)),
      // A preview writes a dataset of its own, so its calls stay out of production's numbers.
      CALLS: Cloudflare.AnalyticsEngine.Dataset("CALLS", {
        dataset: production
          ? RESOURCES.CALLS.dataset
          : `${RESOURCES.CALLS.dataset}_preview`,
      }),
      SHARED_REPORTS,
      ACCOUNTS,
    };

    // Cloudflare Email Service, for the sign-in codes and the waitlist's emails, which both Workers
    // bind. Locally, each email is kept instead of sent; a preview binds none.
    const mail: Mail = {};

    if (!preview) {
      mail.EMAIL = Cloudflare.Email.SendEmail("EMAIL", {
        allowedSenderAddresses: [ACCOUNTS_FROM],
      });
    }

    // The website's fixed files (scripts/assets.ts, issue #202), which the MCP server's Worker
    // binds as ASSETS and serves itself only in a local run (src/index.ts). The website writes the
    // same files into its own public/ as it builds.
    const assets = yield* Build("ServerAssets", {
      command: "node scripts/assets.ts .generated/assets",
      cwd: path("."),
      outdir: ".generated/assets",
      memo: {
        include: [
          "src/**",
          "scripts/**",
          "assets/**",
          "workers.config.ts",
          "../src/**",
          "../package.json",
        ],
      },
    });

    const server = yield* Cloudflare.Worker("Server", {
      name: named(SERVER_NAME),
      main: path("src/index.ts"),
      ...runtime,
      workersDev,
      // The premium server and the former hostnames (workers.config.ts), and the server's own paths
      // on agentic-seo.org, where the website has the custom domain (issue #168).
      domain: production
        ? { name: SERVER_DOMAINS[0] ?? "", aliases: SERVER_DOMAINS.slice(1) }
        : undefined,
      routes: production
        ? SERVER_ROUTE_PATHS.map((at) => ({
            pattern: `${HOST}${at}`,
            zoneName: HOST,
          }))
        : undefined,
      // Fetches OpenAI's list of ChatGPT connector addresses once a day, and deletes the waitlist's
      // expired addresses.
      crons: [DAILY_CRON],
      assets: { directory: assets.outdir, runWorkerFirst: true },
      env: {
        ...(yield* variables(SERVER_VARS, production)),
        ...(yield* localSecrets(SERVER_SECRETS, production)),
        ...shared,
        ...mail,
        WAITLIST,
        OAUTH_KV,
        // The day's count of outgoing requests, the sites each caller audited today, and ChatGPT's
        // connector addresses. The website binds it too. It has kept its data in SQLite since its
        // first deploy; the binding keeps its name and class, so the deploy that adopts the Worker
        // finds the live class.
        STATE: Cloudflare.DurableObject(STATE_CLASS, { storage: "sqlite" }),
        // The Workflow that runs a background crawl seo_start_crawl started (src/crawls.ts). The
        // website starts none, so it binds none.
        CRAWLS: Cloudflare.Workflow(CRAWLS_WORKFLOW.className, {
          className: CRAWLS_WORKFLOW.className,
          workflowName: named(CRAWLS_WORKFLOW.name),
        }),
        // Browser Run (issue #230), for a subscriber's `render` on the premium server
        // (src/browser.ts). It fetches nothing itself: every request it makes is answered by the
        // audit's own gated, signed fetch.
        BROWSER: Cloudflare.Browser("BROWSER"),
      },
      build: {
        input: {
          // The npm package's version and the rate limits, which the pages and the refusals state.
          transform: { define: defines("mcp") },
          // The optional packages behind rendering and Lighthouse, which the hosted Workers leave
          // out: each import gets a module that fails to load, as a missing package does.
          resolve: {
            alias: {
              playwright: UNAVAILABLE,
              lighthouse: UNAVAILABLE,
              "lighthouse/core/config/desktop-config.js": UNAVAILABLE,
              "chrome-launcher": UNAVAILABLE,
            },
          },
        },
      },
    }).pipe(Alchemy.AdoptPolicy.adopt(production), keep);

    const site = yield* Cloudflare.Website.Nextjs("Site", {
      name: named(SITE_NAME),
      rootDir: path("site"),
      ...runtime,
      workersDev,
      domain: production
        ? { name: SITE_DOMAINS[0] ?? "", aliases: SITE_DOMAINS.slice(1) }
        : undefined,
      memo: SITE_INPUTS,
      // The fixed files and Next.js's own are served before the Worker runs, as before (issue
      // #202): a request for one costs no invocation, and the files' _headers apply.
      assets: { runWorkerFirst: false },
      // open-next.config.ts names the build: the fixed files into public/, then Next.js's.
      openNext: { minify: true },
      env: {
        ...(yield* variables(SITE_VARS, production)),
        ...(yield* localSecrets(SITE_SECRETS, production)),
        ...shared,
        ...mail,
        ...rateLimits(SITE_RATE_LIMITS, namespaceOffset(stage)),
        WAITLIST,
        // The MCP server's Durable Object, so the form's requests count in the same day. It runs
        // the code the MCP server last deployed, which deploys first: keep its methods additive
        // (src/state.ts).
        STATE: Cloudflare.DurableObject(STATE_CLASS, {
          scriptName: server.workerName,
        }),
      },
    }).pipe(Alchemy.AdoptPolicy.adopt(production), keep);

    return { server: server.url, site: site.url };
  })
);
