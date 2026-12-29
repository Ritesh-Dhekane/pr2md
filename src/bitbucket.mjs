// Bitbucket reads used by the CLI. `api` is the GET-only client from client.mjs.

const enc = encodeURIComponent;
const user = (u) => (u ? { display_name: u.display_name, nickname: u.nickname, uuid: u.uuid } : null);
const query = (params) => Object.entries(params).filter(([, v]) => v != null).map(([k, v]) => `${k}=${enc(v)}`).join("&");
// List endpoints may leave participants out; this asks for them (syntax per the API's partial-response docs).
const WITH_PEOPLE = "+values.participants,+values.reviewers";

export async function whoami(api) {
  return user(await api.get("/user"));
}

export async function listRepos(api, workspace) {
  const { values, truncated } = await api.getAll(`/repositories/${enc(workspace)}?${query({ sort: "-updated_on" })}`);
  return { values: values.map((r) => ({ slug: r.slug, name: r.name, updated_on: r.updated_on, main_branch: r.mainbranch?.name })), truncated };
}

/** Reviewers (everyone asked to review) with their state taken from participants. */
function people(pr) {
  const state = (p) => p.state ?? (p.approved ? "approved" : null);
  const byUuid = new Map((pr.participants ?? []).map((p) => [p.user?.uuid, p]));
  const reviewers = (pr.reviewers ?? []).map((r) => ({ ...user(r), state: state(byUuid.get(r.uuid) ?? {}) ?? "pending" }));
  for (const p of pr.participants ?? []) {
    if (p.role === "REVIEWER" && !reviewers.some((r) => r.uuid === p.user?.uuid)) reviewers.push({ ...user(p.user), state: state(p) ?? "pending" });
  }
  const others = (pr.participants ?? []).filter((p) => p.role !== "REVIEWER").map((p) => ({ ...user(p.user), state: state(p) ?? "commented" }));
  return { reviewers, others };
}

export function pullRequest(pr) {
  return {
    repo: pr.destination?.repository?.full_name?.split("/")[1] ?? pr.destination?.repository?.name,
    id: pr.id,
    title: pr.title,
    state: pr.state,
    draft: Boolean(pr.draft),
    author: user(pr.author),
    source: pr.source?.branch?.name,
    destination: pr.destination?.branch?.name,
    ...people(pr),
    comment_count: pr.comment_count ?? 0,
    task_count: pr.task_count ?? 0,
    created_on: pr.created_on,
    updated_on: pr.updated_on,
    link: pr.links?.html?.href,
  };
}

/** Rows from list endpoints; a row without participants is fetched in full so its review state is known. */
async function complete(api, values) {
  return Promise.all(values.map((pr) => ("participants" in pr || !pr.links?.self?.href ? pr : api.get(pr.links.self.href))));
}

/**
 * Pull requests in the given repos. `mine` uses the workspace-wide "authored by" list; `reviewer` (a uuid)
 * keeps those where that user is a reviewer. Newest update first.
 */
export async function listPullRequests(api, { workspace, repos, state = "OPEN", mine, reviewer }) {
  const pages = [];
  if (mine) {
    const page = await api.getAll(`/workspaces/${enc(workspace)}/pullrequests/${enc(mine)}?${query({ state, fields: WITH_PEOPLE })}`);
    if (repos?.length) page.values = page.values.filter((pr) => repos.includes(pr.destination?.repository?.full_name?.split("/")[1]));
    pages.push(page);
  } else {
    const q = reviewer ? `state="${state}" AND reviewers.uuid="${reviewer}"` : undefined;
    for (const repo of repos) {
      pages.push(await api.getAll(`/repositories/${enc(workspace)}/${enc(repo)}/pullrequests?${query({ state: q ? null : state, q, sort: "-updated_on", fields: WITH_PEOPLE })}`));
    }
  }
  const values = (await complete(api, pages.flatMap((p) => p.values))).map(pullRequest);
  values.sort((a, b) => (b.updated_on ?? "").localeCompare(a.updated_on ?? ""));
  return { values, truncated: pages.some((p) => p.truncated) };
}

/** Open PRs where `me` is a reviewer and has not approved, oldest first. */
export async function reviewQueue(api, { workspace, repos, me }) {
  const { values, truncated } = await listPullRequests(api, { workspace, repos, reviewer: me });
  const waiting = values.filter((pr) => pr.reviewers.find((r) => r.uuid === me)?.state !== "approved");
  return { values: waiting.sort((a, b) => (a.created_on ?? "").localeCompare(b.created_on ?? "")), truncated };
}

/** One PR with its description, build statuses and tasks. */
export async function getPullRequest(api, { workspace, repo, id }) {
  const base = `/repositories/${enc(workspace)}/${enc(repo)}/pullrequests/${enc(id)}`;
  const [pr, statuses, tasks] = await Promise.all([api.get(base), api.getAll(`${base}/statuses`), api.getAll(`${base}/tasks`)]);
  return {
    ...pullRequest(pr),
    head_commit: pr.source?.commit?.hash ?? null,
    description: pr.description ?? pr.summary?.raw ?? "",
    close_source_branch: Boolean(pr.close_source_branch),
    merge_commit: pr.merge_commit?.hash ?? null,
    builds: statuses.values.map((s) => ({ name: s.name ?? s.key, state: s.state, url: s.url, updated_on: s.updated_on, commit: s.commit?.hash ?? null })),
    tasks: tasks.values.map((t) => ({ id: t.id, state: t.state, text: t.content?.raw ?? "", creator: user(t.creator) })),
    truncated: statuses.truncated || tasks.truncated,
  };
}

/**
 * Comments as threads (replies nested under their parent). Deleted comments are dropped unless they still
 * have replies. With `unresolved`, only threads whose first comment is not resolved.
 */
export async function listComments(api, { workspace, repo, id, unresolved }) {
  const { values, truncated } = await api.getAll(`/repositories/${enc(workspace)}/${enc(repo)}/pullrequests/${enc(id)}/comments`);
  const byId = new Map(
    values.map((c) => [
      c.id,
      {
        id: c.id,
        parent: c.parent?.id ?? null,
        author: user(c.user),
        created_on: c.created_on,
        updated_on: c.updated_on,
        deleted: Boolean(c.deleted),
        text: c.content?.raw ?? "",
        inline: c.inline ? { path: c.inline.path, from: c.inline.from ?? null, to: c.inline.to ?? null } : null,
        resolved: Boolean(c.resolution),
        replies: [],
      },
    ]),
  );
  const roots = [];
  for (const c of byId.values()) (byId.get(c.parent)?.replies ?? roots).push(c);
  const prune = (list) => list.filter((c) => ((c.replies = prune(c.replies)), !c.deleted || c.replies.length));
  const threads = prune(roots).filter((t) => !unresolved || !t.resolved);
  return { values: threads, truncated };
}
