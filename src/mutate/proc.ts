import { spawn } from "node:child_process";
import { createWriteStream, mkdirSync } from "node:fs";
import { dirname } from "node:path";

/** Process groups we started; killed if pr-gate itself is interrupted, so nothing keeps running in the background. */
const live = new Set<number>();
let hooked = false;
function hookSignals() {
  if (hooked) return;
  hooked = true;
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      for (const pid of live) { try { process.kill(-pid, "SIGKILL"); } catch { /* gone */ } }
      process.exit(130);
    });
  }
}

export interface RunResult {
  code: number | null;
  ms: number;
  timedOut: boolean;
}

/** Run a command, streaming combined output to `logFile`. On timeout the whole process group is killed. */
export function run(
  cmd: string, args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv; timeoutMs?: number; logFile: string },
): Promise<RunResult> {
  mkdirSync(dirname(opts.logFile), { recursive: true });
  const log = createWriteStream(opts.logFile, { flags: "a" });
  log.write(`\n$ ${cmd} ${args.join(" ")}   (cwd ${opts.cwd})\n`);
  const t0 = Date.now();
  return new Promise((resolve) => {
    hookSignals();
    const child = spawn(cmd, args, { cwd: opts.cwd, env: opts.env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    if (child.pid) live.add(child.pid);
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    let timedOut = false;
    const timer = opts.timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try { process.kill(-child.pid!, "SIGKILL"); } catch { /* already gone */ }
        }, opts.timeoutMs)
      : null;
    let finished = false;
    const done = (code: number | null) => {
      if (finished) return; // 'error' and 'close' can both fire when a spawn fails
      finished = true;
      if (child.pid) live.delete(child.pid);
      if (timer) clearTimeout(timer);
      log.write(`\n[exit ${code}${timedOut ? ", TIMED OUT" : ""} after ${Date.now() - t0} ms]\n`);
      log.end();
      resolve({ code, ms: Date.now() - t0, timedOut });
    };
    child.on("error", (e) => { if (!finished) log.write(`spawn error: ${e.message}\n`); done(null); });
    child.on("close", (code) => done(code));
  });
}
