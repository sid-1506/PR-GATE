import { parse } from "@babel/parser";

/** Loosely typed Babel node. We only touch a handful of node kinds, so a structural type keeps this file small. */
export interface N {
  type: string;
  start: number;
  end: number;
  loc: { start: { line: number }; end: { line: number } };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [key: string]: any;
}

const SKIP_KEYS = new Set(["loc", "leadingComments", "trailingComments", "innerComments", "extra", "comments", "tokens", "errors", "range"]);

export function isNode(v: unknown): v is N {
  return typeof v === "object" && v !== null && typeof (v as N).type === "string";
}

/** Pre-order walk. Return `false` from the visitor to skip a node's children. */
export function walk(node: N, visit: (n: N, parent: N | null) => boolean | void, parent: N | null = null): void {
  if (visit(node, parent) === false) return;
  for (const key of Object.keys(node)) {
    if (SKIP_KEYS.has(key)) continue;
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) walk(c, visit, node);
    } else if (isNode(v)) {
      walk(v, visit, node);
    }
  }
}

export function parseSource(code: string, filename: string): N {
  const isTs = /\.(c|m)?tsx?$/.test(filename);
  const attempts: string[][] = isTs && !/\.tsx$/.test(filename)
    ? [["typescript"], ["typescript", "jsx"]]
    : [["typescript", "jsx"], ["typescript"]];
  let lastErr: unknown;
  for (const plugins of attempts) {
    try {
      const ast = parse(code, {
        sourceType: "module",
        allowReturnOutsideFunction: true,
        errorRecovery: false,
        plugins: [...plugins, "decorators-legacy"] as never,
      }) as unknown as N;
      return ast;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export function isCall(n: N): boolean {
  return n.type === "CallExpression" || n.type === "OptionalCallExpression";
}
export function isMember(n: N): boolean {
  return n.type === "MemberExpression" || n.type === "OptionalMemberExpression";
}

/** Property name of `a.b` / `a["b"]`, or the name of an Identifier. */
export function propName(n: N): string | null {
  if (n.type === "Identifier") return n.name;
  if (isMember(n)) {
    const p = n.property;
    if (!n.computed && p.type === "Identifier") return p.name;
    if (p.type === "StringLiteral") return p.value;
  }
  return null;
}

/** Name of the function being called: `foo()` -> foo, `a.foo()` -> foo. */
export function calleeName(call: N): string | null {
  return propName(call.callee);
}

export function unwrap(n: N): N {
  let cur = n;
  while (
    cur.type === "TSAsExpression" || cur.type === "TSNonNullExpression" || cur.type === "ParenthesizedExpression" ||
    cur.type === "AwaitExpression" || cur.type === "TSSatisfiesExpression" || cur.type === "TSTypeAssertion"
  ) {
    cur = cur.expression ?? cur.argument;
  }
  return cur;
}
