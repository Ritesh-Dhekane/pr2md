import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "../src/client.mjs";
import { readConfig } from "../src/config.mjs";

const TOKEN = "tok-SECRET-123";
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers });

/** A fake fetch that answers with the given responses in order and records every call. */
function fakeFetch(...responses) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
}

test("sends GET with Basic auth when an email is set, Bearer otherwise", async () => {
  const basic = fakeFetch(json({ ok: 1 }));
  await createClient({ email: "a@b.c", token: TOKEN, fetch: basic.fetch }).get("/user");
  assert.equal(basic.calls[0].url, "https://api.bitbucket.org/2.0/user");
  assert.equal(basic.calls[0].init.method, "GET");
  assert.equal(basic.calls[0].init.headers.Authorization, "Basic " + Buffer.from(`a@b.c:${TOKEN}`).toString("base64"));

  const bearer = fakeFetch(json({ ok: 1 }));
  await createClient({ token: TOKEN, fetch: bearer.fetch }).get("/user");
  assert.equal(bearer.calls[0].init.headers.Authorization, `Bearer ${TOKEN}`);
});

test("refuses every method but GET, before any request", async () => {
  const { fetch, calls } = fakeFetch();
  const client = createClient({ token: TOKEN, fetch });
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "post"]) {
    await assert.rejects(client.get("/x", { method }), /read-only/);
  }
  assert.equal(calls.length, 0);
});

test("never sends the token outside the API", async () => {
  const { fetch, calls } = fakeFetch();
  await assert.rejects(createClient({ token: TOKEN, fetch }).get("https://evil.example/2.0/x"), /outside/);
  assert.equal(calls.length, 0);
});

test("follows next links up to the page cap and reports truncation", async () => {
  const page = (n, next) => json({ values: [n], next });
  const { fetch, calls } = fakeFetch(
    page(1, "https://api.bitbucket.org/2.0/r?page=2"),
    page(2, "https://api.bitbucket.org/2.0/r?page=3"),
    page(3, "https://api.bitbucket.org/2.0/r?page=4"),
  );
  const result = await createClient({ token: TOKEN, fetch }).getAll("/r", { pages: 2 });
  assert.deepEqual(result, { values: [1, 2], truncated: true });
  assert.match(calls[0].url, /\/r\?pagelen=50$/);

  const last = fakeFetch(page(1, undefined));
  assert.deepEqual(await createClient({ token: TOKEN, fetch: last.fetch }).getAll("/r?q=x"), { values: [1], truncated: false });
});

test("retries 429 and 5xx, waiting Retry-After seconds when given", async () => {
  const waits = [];
  const { fetch, calls } = fakeFetch(json({}, 429, { "Retry-After": "7" }), json({}, 503), json({ ok: 1 }));
  const body = await createClient({ token: TOKEN, fetch, sleep: async (ms) => waits.push(ms) }).get("/x");
  assert.deepEqual(body, { ok: 1 });
  assert.equal(calls.length, 3);
  assert.deepEqual(waits, [7000, 3000]);
});

test("gives a hint for 401/403/404 and never shows the token", async () => {
  const leaky = { error: { message: `bad credentials ${TOKEN}` } };
  for (const [status, hint] of [[401, /wrong or expired/], [403, /read scope/], [404, /not found/]]) {
    const { fetch } = fakeFetch(json(leaky, status));
    const err = await createClient({ email: "a@b.c", token: TOKEN, fetch }).get("/x").catch((e) => e);
    assert.match(err.message, hint);
    assert.ok(!err.message.includes(TOKEN), err.message);
  }
  const { fetch } = fakeFetch(new Error(`connect failed Bearer ${TOKEN}`));
  const err = await createClient({ token: TOKEN, fetch }).get("/x").catch((e) => e);
  assert.ok(!err.message.includes(TOKEN), err.message);
});

test("config names what is missing and splits the repo list", () => {
  assert.throws(() => readConfig({}), /BITBUCKET_TOKEN, BITBUCKET_WORKSPACE/);
  assert.deepEqual(readConfig({ BITBUCKET_TOKEN: TOKEN, BITBUCKET_WORKSPACE: "ws", BITBUCKET_REPOS: "a, b,," }), {
    email: undefined,
    token: TOKEN,
    workspace: "ws",
    repos: ["a", "b"],
  });
});
