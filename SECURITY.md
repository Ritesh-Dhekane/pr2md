# Security

## Your token

- pr2md reads the token from the environment or a `.env` file on your machine. It is never written anywhere,
  and it is sent only to `https://api.bitbucket.org/2.0`, in the `Authorization` header.
- The token, and the Basic auth value built from it, are blanked out of every error message pr2md prints.
- `.env` and `.env.*` are git-ignored. Don't commit them, paste them into an issue, or share them with an agent.
- Create the token with read scopes only (see the README) and a short expiry. Revoke it at
  <https://id.atlassian.com/manage-profile/security/api-tokens> if it leaks.

## Read-only

The only HTTP client in pr2md sends GET requests and refuses any other method. A token with read scopes only
means Bitbucket also refuses writes, even if that check were ever bypassed.

## Reporting a problem

Please open a GitHub issue without any secrets in it, or use GitHub's private vulnerability reporting on this
repository for anything sensitive.
