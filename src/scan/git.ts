import { execFileSync } from "node:child_process";

export function git(repo: string, args: string[], opts: { allowFail?: boolean } = {}): string {
  try {
    return execFileSync("git", ["-C", repo, "-c", "core.quotepath=false", ...args], {
      encoding: "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (e) {
    if (opts.allowFail) return "";
    const err = e as { stderr?: Buffer | string; message: string };
    throw new Error(`git ${args.join(" ")} failed: ${String(err.stderr ?? err.message).trim()}`);
  }
}

/** The commit the PR branched from. Falls back to `base` itself if no merge-base exists (shallow clone). */
export function mergeBase(repo: string, base: string, head: string): string {
  const mb = git(repo, ["merge-base", base, head], { allowFail: true }).trim();
  return mb || git(repo, ["rev-parse", base]).trim();
}

export interface ChangedFile {
  path: string;
  /** 1-based line numbers in the head version that the PR added or modified. */
  added: Set<number>;
}

/** Parse `git diff -U0` output into added line numbers per (new) file path. */
export function parseUnifiedZero(diff: string): ChangedFile[] {
  const out: ChangedFile[] = [];
  let cur: ChangedFile | null = null;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ")) {
      const p = line.slice(4);
      if (p === "/dev/null") { cur = null; continue; }
      cur = { path: p.startsWith("b/") ? p.slice(2) : p, added: new Set() };
      out.push(cur);
    } else if (line.startsWith("@@") && cur) {
      const m = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
      if (!m) continue;
      const start = Number(m[1]);
      const count = m[2] === undefined ? 1 : Number(m[2]);
      for (let i = 0; i < count; i++) cur.added.add(start + i);
    }
  }
  return out;
}

export function changedFiles(repo: string, from: string, head: string): ChangedFile[] {
  const diff = git(repo, ["diff", "--unified=0", "--no-color", "--no-ext-diff", "-M", "--diff-filter=AMR", from, head]);
  return parseUnifiedZero(diff);
}

export function showFile(repo: string, rev: string, path: string): string | null {
  const out = git(repo, ["show", `${rev}:${path}`], { allowFail: true });
  return out === "" ? null : out;
}
