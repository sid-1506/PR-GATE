import { N, isNode, parseSource, walk } from "../scan/ast.js";
import { changedFiles, showFile } from "../scan/git.js";

const JS_TS = /\.(c|m)?(t|j)sx?$/;
const NOT_SOURCE = /\.d\.ts$|(\.|-|_)(test|spec)\.|(^|\/)(__tests__|tests?|e2e|playwright|__mocks__|fixtures?|scripts|docs)\/|\.stories\.|\.config\.|(^|\/)(mock|mocks)\./;

export function isSourceFile(path: string): boolean {
  return JS_TS.test(path) && !NOT_SOURCE.test(path);
}

export interface SourceChange {
  file: string;
  /** All lines added/changed in head. */
  added: number[];
  /** Subset of `added` that is executable logic (inside a function body). */
  logic: number[];
  /** Contiguous runs of `added`, for Stryker's `file:start-end`. */
  ranges: [number, number][];
}

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration", "FunctionExpression", "ArrowFunctionExpression", "ObjectMethod", "ClassMethod", "ClassPrivateMethod",
]);

/** Lines (1-based) that sit inside some function body: statements of a block body, or the expression of an arrow. */
export function functionBodyLines(code: string, file: string): Set<number> {
  const out = new Set<number>();
  let ast: N;
  try { ast = parseSource(code, file); } catch { return out; }
  const mark = (n: N) => { for (let l = n.loc.start.line; l <= n.loc.end.line; l++) out.add(l); };
  walk(ast, (n) => {
    if (!FUNCTION_TYPES.has(n.type) || !isNode(n.body)) return;
    const body = n.body as N;
    if (body.type === "BlockStatement") {
      for (const st of body.body as N[]) {
        if (st.type.startsWith("TS") || st.type === "ImportDeclaration") continue; // nested type declarations are not logic
        mark(st);
      }
    } else mark(body);
  });
  return out;
}

export function compress(lines: number[]): [number, number][] {
  const sorted = [...new Set(lines)].sort((a, b) => a - b);
  const out: [number, number][] = [];
  for (const l of sorted) {
    const last = out[out.length - 1];
    if (last && l === last[1] + 1) last[1] = l;
    else out.push([l, l]);
  }
  return out;
}

const isBlankOrComment = (t: string) => /^\s*$|^\s*(\/\/|\/\*|\*)/.test(t);

export function sourceChanges(repo: string, mergeBase: string, head: string): SourceChange[] {
  const out: SourceChange[] = [];
  for (const cf of changedFiles(repo, mergeBase, head)) {
    if (!isSourceFile(cf.path)) continue;
    const code = showFile(repo, head, cf.path);
    if (code === null) continue;
    const text = code.split("\n");
    const body = functionBodyLines(code, cf.path);
    const added = [...cf.added].filter((l) => l <= text.length).sort((a, b) => a - b);
    const logic = added.filter((l) => body.has(l) && !isBlankOrComment(text[l - 1] ?? ""));
    out.push({ file: cf.path, added, logic, ranges: compress(added) });
  }
  return out;
}
