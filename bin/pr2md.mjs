#!/usr/bin/env node
import { loadEnv, readConfig } from "../src/config.mjs";
import { createClient } from "../src/client.mjs";
import { whoami, listRepos, listPullRequests, reviewQueue, getPullRequest, listComments } from "../src/bitbucket.mjs";
import { prTable, prDetail, commentThreads, repoList } from "../src/format.mjs";

const USAGE = `Usage: pr2md prs [--repo a,b] [--state OPEN|MERGED|DECLINED|SUPERSEDED] [--mine] [--reviewing]
       pr2md queue                              open PRs waiting for my review, oldest first
       pr2md show <repo> <id>                   detail, reviewers, builds, tasks, description
       pr2md comments <repo> <id> [--unresolved]
       pr2md repos | whoami
Options: --json, --workspace <ws>, --env <path>. Read-only: it never changes anything in Bitbucket.
Credentials: BITBUCKET_TOKEN, BITBUCKET_WORKSPACE, optional BITBUCKET_EMAIL and BITBUCKET_REPOS (environment or .env).`;

const args = process.argv.slice(2);
const VALUED = ["--repo", "--state", "--workspace", "--env"];
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const [command, ...rest] = args.filter((a, i) => !a.startsWith("--") && !VALUED.includes(args[i - 1]));
const COMMANDS = ["prs", "queue", "show", "comments", "repos", "whoami"];
if (!COMMANDS.includes(command) || args.includes("--help")) {
  console.log(USAGE);
  process.exit(args.includes("--help") ? 0 : 1);
}

try {
  loadEnv(flag("--env"));
  const config = readConfig();
  const workspace = flag("--workspace") ?? config.workspace;
  const api = createClient(config);
  const json = args.includes("--json");
  const print = (data, markdown) => console.log(json ? JSON.stringify(data, null, 2) : markdown(data));

  // Repos for listing: --repo, else BITBUCKET_REPOS, else every repo in the workspace.
  const repos = async () => flag("--repo")?.split(",").map((r) => r.trim()).filter(Boolean) ?? (config.repos.length ? config.repos : (await listRepos(api, workspace)).values.map((r) => r.slug));
  const target = () => {
    const [repo, id] = rest;
    if (!repo || !/^\d+$/.test(id ?? "")) throw new Error(`${command} needs <repo> <id>, e.g. pr2md ${command} my-repo 42`);
    return { workspace, repo, id };
  };

  if (command === "whoami") print(await whoami(api), (u) => `${u.display_name} (${u.nickname}) ${u.uuid}`);
  else if (command === "repos") print(await listRepos(api, workspace), repoList);
  else if (command === "queue") print(await reviewQueue(api, { workspace, repos: await repos(), me: (await whoami(api)).uuid }), prTable);
  else if (command === "prs") {
    const state = (flag("--state") ?? "OPEN").toUpperCase();
    if (!["OPEN", "MERGED", "DECLINED", "SUPERSEDED"].includes(state)) throw new Error(`Unknown --state ${state}`);
    const mine = args.includes("--mine");
    const me = mine || args.includes("--reviewing") ? (await whoami(api)).uuid : undefined;
    // --mine searches the whole workspace, so it only narrows by repo when --repo is given.
    const list = mine ? flag("--repo")?.split(",").map((r) => r.trim()) : await repos();
    print(await listPullRequests(api, { workspace, repos: list, state, mine: mine ? me : undefined, reviewer: mine ? undefined : me }), prTable);
  } else if (command === "show") print(await getPullRequest(api, target()), prDetail);
  else print(await listComments(api, { ...target(), unresolved: args.includes("--unresolved") }), commentThreads);
} catch (err) {
  console.error(`pr2md: ${err.message}`);
  process.exit(1);
}
