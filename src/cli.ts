#!/usr/bin/env node
import { parseArgs } from "node:util";
import { writeFileSync } from "node:fs";
import { formatSummary, scanDiff } from "./scan/index.js";

const USAGE = `pr-gate <command>

Commands:
  scan --repo <path> --base <sha> --head <sha> [--out <file>] [--quiet]
      Flag weak assertions in the test code added between <base> and <head>.
      JSON goes to stdout (or --out), the readable summary goes to stderr.
`;

function main(argv: string[]): number {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === "--help" || cmd === "-h") {
    process.stdout.write(USAGE);
    return cmd ? 0 : 1;
  }
  if (cmd !== "scan") {
    process.stderr.write(`unknown command: ${cmd}\n\n${USAGE}`);
    return 1;
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      repo: { type: "string" }, base: { type: "string" }, head: { type: "string" },
      out: { type: "string" }, quiet: { type: "boolean", default: false },
    },
  });
  if (!values.repo || !values.base || !values.head) {
    process.stderr.write("scan needs --repo, --base and --head\n");
    return 1;
  }
  const result = scanDiff(values.repo, values.base, values.head);
  const json = JSON.stringify(result, null, 2) + "\n";
  if (values.out) writeFileSync(values.out, json);
  else process.stdout.write(json);
  if (!values.quiet) process.stderr.write(formatSummary(result) + "\n");
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  process.stderr.write(`pr-gate: ${(e as Error).message}\n`);
  process.exitCode = 2;
}
