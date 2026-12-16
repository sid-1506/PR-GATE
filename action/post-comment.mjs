// Posts (or updates) the single pr-gate comment on the pull request. No dependencies: Node 20+ fetch.
// On a pull request from a fork the default token is read-only; then we say so and leave the verdict in the job summary.
import { readFileSync } from "node:fs";

const MARKER = "<!-- pr-gate -->";
const { GITHUB_API_URL = "https://api.github.com", GITHUB_REPOSITORY, PR_NUMBER, GH_TOKEN, COMMENT_FILE } = process.env;
if (!GITHUB_REPOSITORY || !PR_NUMBER || !GH_TOKEN || !COMMENT_FILE) {
  console.log("pr-gate: not a pull_request event or no token; skipping the PR comment");
  process.exit(0);
}
const body = readFileSync(COMMENT_FILE, "utf8");
const headers = {
  Authorization: `Bearer ${GH_TOKEN}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "pr-gate",
};
const api = (path, init = {}) => fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}${path}`, { ...init, headers: { ...headers, ...(init.headers ?? {}) } });

let existing = null;
for (let page = 1; page <= 10 && !existing; page++) {
  const r = await api(`/issues/${PR_NUMBER}/comments?per_page=100&page=${page}`);
  if (!r.ok) break;
  const list = await r.json();
  existing = list.find((c) => typeof c.body === "string" && c.body.startsWith(MARKER)) ?? null;
  if (list.length < 100) break;
}
const res = existing
  ? await api(`/issues/comments/${existing.id}`, { method: "PATCH", body: JSON.stringify({ body }) })
  : await api(`/issues/${PR_NUMBER}/comments`, { method: "POST", body: JSON.stringify({ body }) });
if (res.ok) {
  const c = await res.json();
  console.log(`pr-gate: ${existing ? "updated" : "posted"} ${c.html_url}`);
} else if (res.status === 403 || res.status === 404) {
  console.log(`::warning::pr-gate could not comment (HTTP ${res.status}). Pull requests from forks get a read-only token; the verdict is in this job's summary.`);
} else {
  console.log(`::warning::pr-gate comment failed: HTTP ${res.status} ${await res.text()}`);
}
