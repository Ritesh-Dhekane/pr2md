// Markdown output: short enough for a terminal, structured enough for Claude Code to read.

const name = (u) => u?.display_name ?? u?.nickname ?? "unknown";
const day = (iso) => (iso ? iso.slice(0, 10) : "-");
const cell = (text) => String(text ?? "").replaceAll("|", "\\|").replaceAll("\n", " ");
const STATE = { approved: "approved", changes_requested: "changes requested", pending: "pending", commented: "commented" };
const reviewer = (r) => `${name(r)} (${STATE[r.state] ?? r.state})`;
const more = (truncated) => (truncated ? "\n_More results exist than were fetched (page cap)._" : "");

export function prTable({ values, truncated }) {
  if (!values.length) return "No pull requests." + more(truncated);
  const rows = values.map((pr) =>
    [
      pr.repo,
      `[#${pr.id}](${pr.link})`,
      cell(pr.draft ? `[draft] ${pr.title}` : pr.title),
      cell(name(pr.author)),
      cell(`${pr.source} → ${pr.destination}`),
      cell(pr.reviewers.map(reviewer).join(", ") || "-"),
      pr.comment_count,
      pr.task_count,
      day(pr.updated_on),
    ].join(" | "),
  );
  return ["| Repo | PR | Title | Author | Branch | Reviewers | Comments | Open tasks | Updated |", "|---|---|---|---|---|---|---|---|---|", ...rows.map((r) => `| ${r} |`)].join("\n") + `\n\n${values.length} pull requests.` + more(truncated);
}

/** The commit a build ran on, and whether it is the PR's latest (the API gives a short hash for the PR, a full one for builds). */
const builtOn = (commit, head) => (commit ? ` on ${commit.slice(0, 12)}${head ? (commit.slice(0, 12) === head.slice(0, 12) ? ", latest commit" : ", not the latest commit") : ""}` : "");

export function prDetail(pr) {
  const lines = [
    `# ${pr.repo} #${pr.id}: ${pr.title}`,
    "",
    `- State: ${pr.state}${pr.draft ? " (draft)" : ""}`,
    `- Author: ${name(pr.author)}`,
    `- Branch: ${pr.source} → ${pr.destination}${pr.close_source_branch ? " (source branch closes on merge)" : ""}`,
    ...(pr.head_commit ? [`- Latest commit: ${pr.head_commit.slice(0, 12)}`] : []),
    `- Created: ${day(pr.created_on)}, updated: ${day(pr.updated_on)}`,
    `- Comments: ${pr.comment_count}, open tasks: ${pr.task_count}`,
    ...(pr.merge_commit ? [`- Merge commit: ${pr.merge_commit}`] : []),
    `- Link: ${pr.link}`,
    "",
    "## Reviewers",
    ...(pr.reviewers.length ? pr.reviewers.map((r) => `- ${reviewer(r)}`) : ["- none"]),
    ...(pr.others.length ? ["", "## Other participants", ...pr.others.map((r) => `- ${reviewer(r)}`)] : []),
    "",
    "## Builds",
    ...(pr.builds.length ? pr.builds.map((b) => `- ${b.state}: ${b.name}${builtOn(b.commit, pr.head_commit)}${b.url ? ` (${b.url})` : ""}`) : ["- none"]),
    "",
    "## Tasks",
    ...(pr.tasks.length ? pr.tasks.map((t) => `- [${t.state === "RESOLVED" ? "x" : " "}] ${t.text.trim()} (${name(t.creator)})`) : ["- none"]),
    "",
    "## Description",
    pr.description.trim() || "_none_",
  ];
  return lines.join("\n") + more(pr.truncated);
}

const lineOf = (inline) => inline.to ?? inline.from;
const where = (inline) => {
  const line = lineOf(inline);
  return `${inline.path}${line != null ? `:${line}` : ""}${inline.to == null && inline.from != null ? " (old side)" : ""}`;
};

function comment(c, depth) {
  const pad = "  ".repeat(depth);
  const head = `${pad}- **${name(c.author)}** ${day(c.created_on)}${c.updated_on && day(c.updated_on) !== day(c.created_on) ? ` (edited ${day(c.updated_on)})` : ""}: `;
  const body = c.deleted ? "_(deleted)_" : c.text.trim().replaceAll("\n", `\n${pad}  `);
  return [head + body, ...c.replies.map((r) => comment(r, depth + 1))].join("\n");
}

export function commentThreads({ values, truncated }) {
  if (!values.length) return "No comments." + more(truncated);
  const thread = (t) => [`### ${t.inline ? where(t.inline) : "General"}${t.resolved ? " (resolved)" : ""}`, comment(t, 0)].join("\n");
  const inline = values.filter((t) => t.inline).sort((a, b) => a.inline.path.localeCompare(b.inline.path) || (lineOf(a.inline) ?? 0) - (lineOf(b.inline) ?? 0));
  return [...inline, ...values.filter((t) => !t.inline)].map(thread).join("\n\n") + `\n\n${values.length} threads.` + more(truncated);
}

export function repoList({ values, truncated }) {
  return values.map((r) => `- ${r.slug} (main: ${r.main_branch ?? "-"}, updated ${day(r.updated_on)})`).join("\n") + more(truncated);
}
