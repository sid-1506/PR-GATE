import { existsSync, mkdirSync, readFileSync, symlinkSync, rmSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { git } from "../scan/git.js";
import { run } from "./proc.js";

/** Scratch space (clones, logs, the Stryker kit). PR_GATE_WORK moves it, e.g. to $RUNNER_TEMP in the GitHub Action. */
export const WORK = resolve(process.env.PR_GATE_WORK ?? join(process.cwd(), ".work"));
/** PR_GATE_NODE=path: use the node that runs pr-gate and the caller's PATH (CI runners), instead of the pinned local installs. */
const USE_PATH_NODE = process.env.PR_GATE_NODE === "path";
/**
 * Worktrees (with their installed node_modules) live OUTSIDE this project on purpose: Node walks up parent directories
 * when resolving packages, and a worktree inside the pr-gate folder could silently pick up pr-gate's own node_modules.
 */
export const TREES = resolve(process.env.PR_GATE_TREES ?? join(homedir(), ".cache", "pr-gate", "trees"));

/** Node binaries we know how to use. Installed by the user's machine; we only symlink them so PATH picks the right one. */
const NODE_SOURCES: Record<number, string[]> = {
  22: ["/opt/homebrew/opt/node@22/bin", "/usr/local/opt/node@22/bin"],
  24: ["/usr/local/bin", "/opt/homebrew/opt/node@24/bin"],
};

function nodeBinDir(major: number): string | null {
  if (USE_PATH_NODE) return dirname(process.execPath);
  const dir = join(WORK, "node", String(major), "bin");
  if (existsSync(join(dir, "node"))) return dir;
  for (const src of NODE_SOURCES[major] ?? []) {
    if (!existsSync(join(src, "node"))) continue;
    mkdirSync(dir, { recursive: true });
    for (const bin of ["node", "npm", "npx", "corepack"]) {
      if (existsSync(join(src, bin))) symlinkSync(join(src, bin), join(dir, bin));
    }
    return dir;
  }
  return null;
}

export function readJson(path: string): Record<string, any> | null { // eslint-disable-line @typescript-eslint/no-explicit-any
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
}

export function requiredNodeMajor(tree: string): number {
  const need: number[] = [];
  const engines = readJson(join(tree, "package.json"))?.engines?.node as string | undefined;
  const m = engines && /(\d+)/.exec(engines);
  if (m) need.push(Number(m[1]));
  for (const f of [".nvmrc", ".node-version"]) {
    if (existsSync(join(tree, f))) {
      const mm = /(\d+)/.exec(readFileSync(join(tree, f), "utf8"));
      if (mm) need.push(Number(mm[1]));
    }
  }
  return need.some((n) => n >= 24) ? 24 : 22;
}

export function nodePath(major: number): string {
  const dir = nodeBinDir(major);
  if (!dir) throw new Error(`no Node ${major} found on this machine`);
  return join(dir, "node");
}

export function buildEnv(major: number, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const nodeDir = nodeBinDir(major);
  if (!nodeDir) throw new Error(`no Node ${major} found on this machine`);
  if (USE_PATH_NODE) {
    // CI: keep the job's environment (the workflow's own env vars are what the repo's tests expect there)
    return { ...process.env, PATH: `${nodeDir}:${process.env.PATH ?? ""}`, CI: "1", COREPACK_ENABLE_DOWNLOAD_PROMPT: "0", FORCE_COLOR: "0", NO_COLOR: "1", ...extra };
  }
  return {
    HOME: process.env.HOME,
    PATH: [nodeDir, join(WORK, "bin"), "/usr/bin", "/bin", "/usr/sbin", "/sbin"].join(":"),
    CI: "1",
    COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
    COREPACK_ENABLE_AUTO_PIN: "0",
    NODE_OPTIONS: "--max-old-space-size=3072",
    FORCE_COLOR: "0",
    NO_COLOR: "1",
    ...extra,
  };
}

export interface PlaceholderEnv { name: string; value: string; why: string }
const PLACEHOLDER_FILE = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "config", "placeholder-env.json");
/**
 * Placeholder values for env vars that are only needed to build URLs of a service the repo's own tests mock
 * (see config/placeholder-env.json for the rule and the evidence per repo). Never used for real backends.
 */
export function placeholderEnv(repo: string): PlaceholderEnv[] {
  const all = readJson(PLACEHOLDER_FILE)?.repos ?? {};
  return (all[repo] ?? []) as PlaceholderEnv[];
}

export type PackageManager = "pnpm" | "yarn" | "npm";
export function detectPackageManager(tree: string): { pm: PackageManager; berry: boolean } {
  if (existsSync(join(tree, "pnpm-lock.yaml"))) return { pm: "pnpm", berry: false };
  if (existsSync(join(tree, "yarn.lock"))) {
    const pmField = String(readJson(join(tree, "package.json"))?.packageManager ?? "");
    const berry = /yarn@[2-9]|yarn@\d{2}/.test(pmField) || existsSync(join(tree, ".yarnrc.yml"));
    return { pm: "yarn", berry };
  }
  return { pm: "npm", berry: false };
}

export function installCommand(pm: PackageManager, berry: boolean, tree: string): [string, string[]] {
  if (pm === "pnpm") return ["pnpm", ["install", "--frozen-lockfile"]];
  if (pm === "yarn") return berry ? ["yarn", ["install", "--immutable"]] : ["yarn", ["install", "--frozen-lockfile"]];
  return existsSync(join(tree, "package-lock.json")) ? ["npm", ["ci"]] : ["npm", ["install"]];
}

export function cloneDir(repo: string): string {
  return join(WORK, repo.replace("/", "__"));
}

/** Make sure the PR head is available locally and return a clean detached worktree at it. */
export function prepareWorktree(repo: string, pr: number, head: string): string {
  const clone = cloneDir(repo);
  if (!existsSync(join(clone, ".git"))) {
    mkdirSync(WORK, { recursive: true });
    const r = git(WORK, ["clone", "--filter=blob:none", "--no-checkout", `https://github.com/${repo}.git`, clone]);
    void r;
  }
  const ref = `refs/prgate/pr-${pr}`;
  const have = git(clone, ["rev-parse", "-q", "--verify", ref], { allowFail: true }).trim();
  if (!have) git(clone, ["fetch", "-q", "origin", `pull/${pr}/head:${ref}`]);
  const tree = join(TREES, `${repo.replace("/", "__")}-${pr}`);
  if (!existsSync(tree)) {
    mkdirSync(dirname(tree), { recursive: true });
    git(clone, ["worktree", "add", "--detach", "-f", tree, head]);
  }
  return tree;
}

export async function installDeps(tree: string, major: number, logFile: string): Promise<{ ms: number; ok: boolean; detail: string; pm: string; reused: boolean }> {
  const { pm, berry } = detectPackageManager(tree);
  const marker = join(tree, ".pr-gate-installed");
  const [cmd, args] = installCommand(pm, berry, tree);
  if (existsSync(marker)) {
    // reuse an earlier install of this exact worktree; report the time that install really took
    const prev = readJson(marker);
    return { ms: Number(prev?.ms ?? 0), ok: true, detail: "reused earlier install of this worktree", pm, reused: true };
  }
  const r = await run(cmd, args, { cwd: tree, env: buildEnv(major), timeoutMs: 25 * 60_000, logFile });
  if (r.code === 0) {
    const { writeFileSync } = await import("node:fs");
    writeFileSync(marker, JSON.stringify({ at: new Date().toISOString(), ms: r.ms }));
  }
  return { ms: r.ms, ok: r.code === 0, detail: r.timedOut ? "install timed out after 25 min" : `exit ${r.code}`, pm: `${pm}${berry ? " (berry)" : ""}`, reused: false };
}

export function removeTree(repo: string, tree: string): void {
  git(cloneDir(repo), ["worktree", "remove", "--force", tree], { allowFail: true });
  rmSync(tree, { recursive: true, force: true });
}

export function nearestPackageDir(tree: string, file: string): string | null {
  let dir = dirname(join(tree, file));
  while (dir.startsWith(tree)) {
    if (existsSync(join(dir, "package.json"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

export interface RunnerInfo { runner: "vitest" | "jest"; binPath: string; version: string }

/** Which supported test runner a package uses, and the JS entry point to execute it with node. */
export function detectRunner(pkgDir: string, tree: string): RunnerInfo | null {
  const req = createRequire(join(pkgDir, "package.json"));
  const realTree = realpathSync(tree);
  const look = (name: "vitest" | "jest"): RunnerInfo | null => {
    try {
      const pj = req.resolve(`${name}/package.json`);
      if (!realpathSync(pj).startsWith(realTree)) return null; // must be the repo's own runner
      const meta = readJson(pj)!;
      const bin = typeof meta.bin === "string" ? meta.bin : meta.bin?.[name];
      if (!bin) return null;
      return { runner: name, binPath: join(dirname(pj), bin), version: meta.version };
    } catch { return null; }
  };
  const pkg = readJson(join(pkgDir, "package.json")) ?? {};
  const scripts = JSON.stringify(pkg.scripts ?? {});
  const hasCfg = (re: RegExp) => readdirSync(pkgDir).some((f) => re.test(f));
  const v = look("vitest"), j = look("jest");
  if (v && !j) return v;
  if (j && !v) return j;
  if (v && j) {
    if (/vitest/.test(scripts) || hasCfg(/^vitest\./)) return v;
    if (/jest/.test(scripts) || hasCfg(/^jest\./)) return j;
    return v;
  }
  return null;
}

/**
 * Workspace packages the given package depends on (resolved through node_modules symlinks that point back into the repo).
 * Their build output (dist/) is usually needed before tests can import them, exactly as the repo's CI builds before testing.
 */
export function workspaceDeps(tree: string, pkgDir: string): string[] {
  const pkg = readJson(join(pkgDir, "package.json")) ?? {};
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies });
  const realTree = realpathSync(tree);
  const out: string[] = [];
  for (const name of names) {
    for (const base of [pkgDir, tree]) {
      const p = join(base, "node_modules", name);
      if (!existsSync(p)) continue;
      const real = realpathSync(p);
      if (real.startsWith(realTree) && !real.includes(`${"/"}node_modules${"/"}`)) out.push(name);
      break;
    }
  }
  return out;
}

/** Parse JSON-with-comments (turbo.json allows line and block comments, and trailing commas). */
export function parseJsonc(text: string): Record<string, any> | null { // eslint-disable-line @typescript-eslint/no-explicit-any
  let out = "", inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i], nx = text[i + 1];
    if (inStr) {
      if (ch === "\\") { out += ch + nx; i++; continue; }
      if (ch === '"') inStr = false;
      out += ch < " " ? " " : ch;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === "/" && nx === "/") { while (i < text.length && text[i] !== "\n") i++; continue; }
    if (ch === "/" && nx === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i++; continue; }
    out += ch;
  }
  try { return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1")); } catch { return null; }
}

/**
 * What the repo itself says must happen before `test` runs: turbo.json `test.dependsOn` (e.g. ["^build"], ["^build", "build"],
 * ["^build", "gen"]). Returns null when the repo declares nothing; callers then fall back to building dependencies only.
 */
export function turboTestPrereqs(tree: string, pkgName: string): string[] | null {
  if (!existsSync(join(tree, "turbo.json"))) return null;
  const t = parseJsonc(readFileSync(join(tree, "turbo.json"), "utf8"));
  const tasks = (t?.tasks ?? t?.pipeline ?? {}) as Record<string, { dependsOn?: string[] }>;
  const own = join(tree, "package.json");
  void own;
  const task = tasks[`${pkgName}#test`] ?? tasks.test;
  return task?.dependsOn ?? null;
}

export async function buildWorkspaceDeps(
  tree: string, pkgDir: string, pm: PackageManager, env: NodeJS.ProcessEnv, logFile: string,
): Promise<{ ms: number; ok: boolean; detail: string; ran: boolean }> {
  const deps = workspaceDeps(tree, pkgDir);
  const pkgJson = readJson(join(pkgDir, "package.json")) ?? {};
  const name = String(pkgJson.name ?? "");
  const root = readJson(join(tree, "package.json")) ?? {};
  const hasTurbo = existsSync(join(tree, "turbo.json")) && !!({ ...root.devDependencies, ...root.dependencies }.turbo);
  const buildEnv = { ...env, TURBO_TELEMETRY_DISABLED: "1", DO_NOT_TRACK: "1", TURBO_UI: "false" };
  // Prerequisites of `test`, as declared by the repo; default: build the workspace packages it depends on.
  const declared = hasTurbo ? turboTestPrereqs(tree, name) : null;
  const prereqs = (declared ?? ["^build"]).filter((d) => !d.startsWith("$")); // "$ENV" style inputs are not tasks
  const depTasks = prereqs.filter((d) => d.startsWith("^")).map((d) => d.slice(1));
  const selfTasks = prereqs.filter((d) => !d.startsWith("^") && !d.includes("#"));
  if (depTasks.length && deps.length === 0 && selfTasks.length === 0) return { ms: 0, ok: true, detail: "no workspace dependencies", ran: false };
  let ms = 0;
  const steps: [string, string[]][] = [];
  if (hasTurbo) {
    const exec: [string, string[]] = pm === "pnpm" ? ["pnpm", ["exec"]] : pm === "yarn" ? ["yarn", []] : ["npx", []];
    if (depTasks.length && deps.length) steps.push([exec[0], [...exec[1], "turbo", "run", ...depTasks, `--filter=${name}^...`, "--output-logs=errors-only"]]);
    if (selfTasks.length) steps.push([exec[0], [...exec[1], "turbo", "run", ...selfTasks, `--filter=${name}`, "--output-logs=errors-only"]]);
  } else if (pm === "pnpm" && deps.length) {
    steps.push(["pnpm", ["--filter", `${name}^...`, "run", "build"]]);
  } else {
    return { ms: 0, ok: true, detail: deps.length ? `workspace deps ${deps.join(", ")} not built (no turbo, ${pm})` : "nothing to build", ran: false };
  }
  for (const [cmd, args] of steps) {
    const r = await run(cmd, args, { cwd: tree, env: buildEnv, timeoutMs: 20 * 60_000, logFile });
    ms += r.ms;
    if (r.code !== 0) return { ms, ok: false, ran: true, detail: r.timedOut ? "pre-test build timed out after 20 min" : `pre-test step \`${args.slice(-3, -1).join(" ")}\` exit ${r.code}` };
  }
  return { ms, ok: true, ran: steps.length > 0, detail: `ran test prerequisites ${JSON.stringify(prereqs)}${declared ? " (from turbo.json)" : " (default)"}` };
}
