const BASE = "https://api.bitbucket.org/2.0";

const HINTS = {
  401: "the token is wrong or expired (check BITBUCKET_EMAIL and BITBUCKET_TOKEN)",
  403: "the token lacks a read scope for this (see README: read:user, read:workspace, read:repository, read:pullrequest)",
  404: "not found (check the workspace, repo slug and PR id)",
};

/**
 * Read-only Bitbucket Cloud client. It can only send GET: there is no way to pass another method,
 * and anything that tries gets an error before a request is made.
 */
export function createClient({ email, token, fetch = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), maxPages = 5 }) {
  const auth = email ? "Basic " + Buffer.from(`${email}:${token}`).toString("base64") : `Bearer ${token}`;
  const secrets = [token, auth.split(" ")[1]];
  const redact = (text) => secrets.reduce((s, secret) => s.split(secret).join("***"), String(text));

  async function get(path, init = {}) {
    if (init.method && init.method.toUpperCase() !== "GET") throw new Error(`pr2md is read-only: refused ${init.method} ${path}`);
    const url = path.startsWith("https://") ? path : BASE + path;
    // Paging links come from the API; never send the token to any other host.
    if (!url.startsWith(BASE + "/")) throw new Error(`Refusing to call outside ${BASE}: ${url}`);
    for (let attempt = 1; attempt <= 4; attempt++) {
      let res;
      try {
        res = await fetch(url, { method: "GET", headers: { Authorization: auth, Accept: "application/json" } });
      } catch (err) {
        throw new Error(redact(`Network error on ${path}: ${err.message}`));
      }
      if ((res.status === 429 || res.status >= 500) && attempt < 4) {
        const wait = Number(res.headers.get("retry-after"));
        await sleep(wait > 0 ? wait * 1000 : 1500 * attempt);
        continue;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        const detail = body.error?.message ?? res.statusText;
        throw new Error(redact(`${res.status} on ${path}: ${HINTS[res.status] ?? detail}${HINTS[res.status] && detail ? ` (${detail})` : ""}`));
      }
      return init.text ? res.text() : res.json();
    }
  }

  /** Every value of a paged list, up to `pages` pages. `truncated` says more were left. */
  async function getAll(path, { pages = maxPages } = {}) {
    let next = path.includes("pagelen=") ? path : `${path}${path.includes("?") ? "&" : "?"}pagelen=50`;
    const values = [];
    for (let n = 0; next && n < pages; n++) {
      const page = await get(next);
      values.push(...(page.values ?? []));
      next = page.next;
    }
    return { values, truncated: Boolean(next) };
  }

  return { get, getAll };
}
