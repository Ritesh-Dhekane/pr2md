import { existsSync } from "node:fs";

/**
 * Loads .env files into process.env. With --env only that file (it must exist); otherwise .env in the
 * current folder, then the repo root's. None overrides variables already set.
 */
export function loadEnv(envFile) {
  if (envFile) {
    // Checked first: loadEnvFile on a missing path ends the process instead of throwing.
    if (!existsSync(envFile)) throw new Error(`--env file not found: ${envFile}`);
    return process.loadEnvFile(envFile);
  }
  for (const file of [".env", new URL("../.env", import.meta.url)]) {
    try {
      process.loadEnvFile(file);
    } catch {
      /* no .env file there: use the real environment */
    }
  }
}

/** The settings pr2md needs, or an error naming every missing variable. Never includes the token in messages. */
export function readConfig(env = process.env) {
  const missing = ["BITBUCKET_TOKEN", "BITBUCKET_WORKSPACE"].filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`Missing ${missing.join(", ")} (environment or .env; see .env.example).`);
  return {
    email: env.BITBUCKET_EMAIL?.trim() || undefined,
    token: env.BITBUCKET_TOKEN.trim(),
    workspace: env.BITBUCKET_WORKSPACE.trim(),
    repos: (env.BITBUCKET_REPOS ?? "").split(",").map((r) => r.trim()).filter(Boolean),
  };
}
