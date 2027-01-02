# pr2md

Read Bitbucket Cloud pull requests as Markdown, for developers and coding agents working in a terminal:
open PRs, reviewers and their approvals, builds, tasks and threaded comments. No dependencies, Node 22 or newer.

[![A Bitbucket pull request shown as Markdown in the terminal](docs/demo.gif)](https://ritesh-dhekane.github.io/pr2md/)

It is made for the terminal and for coding agents such as Claude Code: the agent runs `pr2md`, reads the
Markdown (or `--json`) and knows where your PRs stand.

**Read-only by design.** pr2md can only send GET requests: its one HTTP client refuses any other method
before a request is made, and it never sends your token to any host other than `api.bitbucket.org`. There is
no command that approves, comments, merges, declines or changes anything. Give it a token with read scopes only,
and Bitbucket itself refuses writes as well.

Bitbucket Cloud only: Bitbucket Server and Data Center are not supported.

Docs, an animated demo and a [setup prompt for your coding agent](https://ritesh-dhekane.github.io/pr2md/#prompt):
<https://ritesh-dhekane.github.io/pr2md/>

## Setup

1. Clone this repo. There is nothing to install. (Optional: `npm link` puts `pr2md` on your PATH.)
2. Create a scoped API token at <https://id.atlassian.com/manage-profile/security/api-tokens>:
   **Create API token with scopes**, choose **Bitbucket**, a short expiry, and only these scopes:
   - `read:user:bitbucket`
   - `read:workspace:bitbucket`
   - `read:repository:bitbucket`
   - `read:pullrequest:bitbucket`

   App passwords no longer work: Bitbucket has retired them.
3. Copy [.env.example](.env.example) to `.env` (it is git-ignored) and fill it in:

   ```
   BITBUCKET_EMAIL=the-email-you-log-into-atlassian-with
   BITBUCKET_TOKEN=the-token
   BITBUCKET_WORKSPACE=your-workspace
   BITBUCKET_REPOS=repo-a,repo-b
   ```

   - `BITBUCKET_EMAIL` is your Atlassian email, not your Bitbucket username.
   - `BITBUCKET_REPOS` is optional. It is the list of repos that `prs` and `queue` look at. Without it they
     look at every repo in the workspace, which is slower in big workspaces.
   - Using a workspace or repository access token instead? Leave `BITBUCKET_EMAIL` empty, and the token is sent
     as a Bearer token.
4. Check it: `npm run smoke` prints who you are and your repos.

pr2md reads `.env` from the folder you run it in, then from its own folder. Variables already set in the
environment win. `--env path/to/.env` reads only that file, so one copy can serve several workspaces.

## Use

```sh
pr2md prs                         # open PRs in your repos, newest update first
pr2md prs --mine                  # your own open PRs, whole workspace
pr2md prs --reviewing             # open PRs where you are a reviewer
pr2md prs --repo web --state MERGED
pr2md queue                       # PRs waiting for your review (not approved by you yet), oldest first
pr2md show web 42                 # reviewers, builds, tasks and description of PR 42 in repo "web"
pr2md comments web 42             # comment threads, grouped by file and line
pr2md comments web 42 --unresolved
pr2md repos                       # repos in the workspace
pr2md whoami
```

Without `npm link`, run `node path/to/pr2md/bin/pr2md.mjs` in place of `pr2md`.

| Option | Meaning |
|---|---|
| `--json` | JSON in place of Markdown. |
| `--repo a,b` | Only these repos (`prs`). |
| `--state S` | `OPEN` (default), `MERGED`, `DECLINED` or `SUPERSEDED` (`prs`). |
| `--mine` / `--reviewing` | PRs you wrote / PRs where you are a reviewer (`prs`). |
| `--unresolved` | Only comment threads that are not resolved (`comments`). |
| `--workspace ws` | Another workspace than `BITBUCKET_WORKSPACE`. |
| `--env path` | Read settings from this file only. |

Lists stop after 5 pages of 50. When more exist, the output says so.

## With Claude Code

Add a line like this to your project's `CLAUDE.md`:

```md
Bitbucket PRs: run `pr2md` (read-only) to check them, e.g. `pr2md prs --mine`, `pr2md queue`,
`pr2md show <repo> <id>`, `pr2md comments <repo> <id> --unresolved`. For a PR's diff, fetch its branch and use git.
```

Then ask things like "which of my PRs still need approval?", "what is waiting for my review?" or
"summarise the unresolved comments on PR 42 in web and fix them".

## Tests

```sh
npm test         # offline, against sample API responses
npm run smoke    # real API, read-only, uses your .env
```

## Security

See [SECURITY.md](SECURITY.md).

## License

MIT

Author: [Ritesh Dhekane](https://ritesh-dhekane.github.io/)
