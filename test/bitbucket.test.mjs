import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createClient } from "../src/client.mjs";
import { listPullRequests, reviewQueue, getPullRequest, listComments, whoami } from "../src/bitbucket.mjs";
import { prTable, prDetail, commentThreads } from "../src/format.mjs";

const data = JSON.parse(readFileSync(new URL("./fixtures/api.json", import.meta.url), "utf8"));
const { participants: _, ...bare7 } = data.pr7;

/** The real client over a fake fetch that answers by URL path; records the URLs asked for. */
function api(routes) {
  const seen = [];
  const fetch = async (url) => {
    seen.push(decodeURIComponent(url));
    const path = decodeURIComponent(new URL(url).pathname).replace("/2.0", "");
    const body = routes[path];
    if (!body) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify(Array.isArray(body) ? { values: body } : body));
  };
  return { api: createClient({ token: "test-token-value", fetch }), seen };
}

const prRoutes = {
  "/repositories/acme/web/pullrequests": [data.pr7, data.pr9],
  "/repositories/acme/web/pullrequests/7": data.pr7,
  "/repositories/acme/web/pullrequests/7/statuses": data.statuses,
  "/repositories/acme/web/pullrequests/7/tasks": data.tasks,
  "/repositories/acme/web/pullrequests/7/comments": data.comments,
  "/workspaces/acme/pullrequests/{u-sam}": [bare7],
  "/user": data.user,
};

test("whoami keeps only name, nickname and uuid", async () => {
  assert.deepEqual(await whoami(api(prRoutes).api), { display_name: "Alex Reviewer", nickname: "alex", uuid: "{u-alex}" });
});

test("lists PRs newest first with each reviewer's state", async () => {
  const { api: client, seen } = api(prRoutes);
  const { values, truncated } = await listPullRequests(client, { workspace: "acme", repos: ["web"] });
  assert.equal(truncated, false);
  assert.deepEqual(values.map((p) => p.id), [9, 7]);
  const pr7 = values[1];
  assert.equal(pr7.repo, "web");
  assert.deepEqual(pr7.reviewers.map((r) => [r.nickname, r.state]), [["alex", "pending"], ["kim", "changes_requested"]]);
  assert.deepEqual(pr7.others.map((r) => [r.nickname, r.state]), [["lee", "commented"]]);
  assert.match(seen[0], /state=OPEN/);
  assert.match(seen[0], /fields=\+values\.participants/);
});

test("--reviewing filters with BBQL; queue drops PRs I approved, oldest first", async () => {
  const { api: client, seen } = api(prRoutes);
  const { values } = await reviewQueue(client, { workspace: "acme", repos: ["web"], me: "{u-alex}" });
  assert.deepEqual(values.map((p) => p.id), [7]);
  assert.match(seen[0], /q=state="OPEN" AND reviewers\.uuid="\{u-alex\}"/);
  assert.doesNotMatch(seen[0], /[?&]state=OPEN/);
});

test("--mine uses the workspace list and fetches rows that lack participants", async () => {
  const { api: client, seen } = api(prRoutes);
  const { values } = await listPullRequests(client, { workspace: "acme", mine: "{u-sam}" });
  assert.deepEqual(values.map((p) => p.id), [7]);
  assert.equal(values[0].reviewers.length, 2);
  assert.ok(seen.some((u) => u.endsWith("/repositories/acme/web/pullrequests/7")));
});

test("show gathers detail, builds and tasks", async () => {
  const pr = await getPullRequest(api(prRoutes).api, { workspace: "acme", repo: "web", id: "7" });
  assert.equal(pr.description, "Adds the login page.");
  assert.deepEqual(pr.builds, [{ name: "Pipeline #12", state: "FAILED", url: "https://bitbucket.org/acme/web/pipelines/12", updated_on: "2026-12-20T11:00:00+00:00", commit: "aaaaaaaaaaaa1111111111111111111111111111" }]);
  assert.equal(pr.head_commit, "aaaaaaaaaaaa");
  assert.deepEqual(pr.tasks.map((t) => t.state), ["UNRESOLVED", "RESOLVED"]);
  const md = prDetail(pr);
  assert.match(md, /- Kim Lead \(changes requested\)/);
  assert.match(md, /- Latest commit: aaaaaaaaaaaa\n/);
  assert.match(md, /- FAILED: Pipeline #12 on aaaaaaaaaaaa, latest commit \(/);
  const build = (commit) => prDetail({ ...pr, builds: [{ name: "CI", state: "SUCCESSFUL", commit }] });
  assert.match(build("bbbbbbbbbbbb2222"), /- SUCCESSFUL: CI on bbbbbbbbbbbb, not the latest commit\n/);
  assert.match(build(null), /- SUCCESSFUL: CI\n/);
  assert.match(md, /- \[ \] Add a test \(Kim Lead\)/);
});

test("comments become threads; deleted ones without replies go; --unresolved drops resolved", async () => {
  const client = api(prRoutes).api;
  const all = await listComments(client, { workspace: "acme", repo: "web", id: "7" });
  assert.deepEqual(all.values.map((t) => t.id), [100, 102, 104]);
  assert.deepEqual(all.values[0].replies.map((r) => r.id), [101]);
  assert.deepEqual(all.values[0].inline, { path: "src/login.js", from: null, to: 12 });

  const open = await listComments(client, { workspace: "acme", repo: "web", id: "7", unresolved: true });
  assert.deepEqual(open.values.map((t) => t.id), [100, 104]);

  const md = commentThreads(all);
  assert.match(md, /### src\/a\.js:3 \(old side\) \(resolved\)/);
  assert.match(md, /### src\/login\.js:12\n- \*\*Kim Lead\*\* 2026-12-02: Why not reuse the helper\?\n  - \*\*Sam Author\*\* 2026-12-03: Good point, done\./);
  assert.match(md, /### General\n- \*\*Lee Bystander\*\* 2026-12-06 \(edited 2026-12-07\): Looks good overall/);
});

test("PR table escapes pipes and marks drafts and truncation", async () => {
  const { values } = await listPullRequests(api(prRoutes).api, { workspace: "acme", repos: ["web"] });
  const md = prTable({ values, truncated: true });
  assert.match(md, /Add login \\\| signup/);
  assert.match(md, /\[draft\] Fix footer/);
  assert.match(md, /page cap/);
  assert.equal(prTable({ values: [], truncated: false }), "No pull requests.");
});

test("inline comment threads are ordered by file, then line", () => {
  const thread = (path, from, to) => ({ inline: { path, from, to }, author: { display_name: "Kim Lead" }, text: "Note", replies: [] });
  const values = [thread("src/b.js", null, 5), thread("src/a.js", null, 100), thread("src/a.js", 20, null), thread("src/a.js", null, 9), thread("src/a.js", null, null)];
  const headings = commentThreads({ values, truncated: false }).match(/^### .*/gm);
  assert.deepEqual(headings, ["### src/a.js", "### src/a.js:9", "### src/a.js:20 (old side)", "### src/a.js:100", "### src/b.js:5"]);
});
