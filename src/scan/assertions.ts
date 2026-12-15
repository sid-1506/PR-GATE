import { N, calleeName, isCall, isMember, propName, unwrap, walk } from "./ast.js";

/**
 * Strength of one assertion.
 *  - weak:     toBeDefined / toBeTruthy / toBeFalsy / not.toBeNull ... (passes for almost any value)
 *  - snapshot: only compares against a stored snapshot
 *  - mock:     only checks that a mock was (or was not) called, with no argument/return check
 *  - strong:   anything else, including assertions we cannot classify (we err on the side of NOT flagging)
 */
export type Category = "weak" | "snapshot" | "mock" | "strong";

export interface AssertEvent {
  kind: "matcher" | "assert-fn" | "opaque";
  matcher: string;
  negated: boolean;
  modifiers: string[];
  category: Category;
  line: number;
  node: N;
  subject?: N;
  args: N[];
}

const SNAPSHOT = new Set([
  "toMatchSnapshot", "toMatchInlineSnapshot", "toMatchFileSnapshot", "toThrowErrorMatchingSnapshot",
  "toThrowErrorMatchingInlineSnapshot", "toHaveScreenshot", "toMatchAriaSnapshot",
]);
const INLINE_SNAPSHOT = new Set(["toMatchInlineSnapshot", "toThrowErrorMatchingInlineSnapshot"]);
/** Presence/count only. toHaveBeenCalledWith(...) is NOT here: it checks arguments, which is real interaction testing. */
const MOCK_CALLED = new Set(["toHaveBeenCalled", "toBeCalled", "toHaveBeenCalledTimes", "toBeCalledTimes", "toHaveBeenCalledOnce"]);
const CHAIN_MODIFIERS = new Set(["not", "resolves", "rejects"]);
const EXPECT_ROOTS = new Set(["expect", "expectTypeOf", "assertType"]);
const ASSERT_NAME = /^(assert|verify|check|ensure|validate|expect|should|must|confirm)([A-Z_0-9]|$)/;
const TL_QUERY = /^(getBy|findBy|getAllBy|findAllBy|waitFor|waitUntil|waitForElementToBeRemoved)/;
const BOOL_CALL = /^(is|has|can|should|will|did|are|was|includes|startsWith|endsWith|some|every|test|equals?|contains|exists|matches)(?![a-z])/;
const BOOL_PROP = /^(is|has|can|should)[A-Z]|^(success|ok|valid|enabled|disabled|visible|hidden|exists|done|passed|checked|selected|active|loading)$/;

function isExpectRootCall(n: N): boolean {
  if (!isCall(n)) return false;
  const c = n.callee;
  if (c.type === "Identifier") return EXPECT_ROOTS.has(c.name);
  // expect.soft(x) / expect.poll(fn) / expect.element(x)
  if (isMember(c) && c.object.type === "Identifier" && c.object.name === "expect") {
    const p = propName(c);
    return p === "soft" || p === "poll" || p === "element";
  }
  return false;
}

function parseMatcherCall(c: N): { root: N; matcher: string; negated: boolean; modifiers: string[] } | null {
  if (!isMember(c.callee)) return null;
  const matcher = propName(c.callee);
  if (!matcher) return null;
  let obj: N = c.callee.object;
  let negated = false;
  const modifiers: string[] = [];
  while (isMember(obj)) {
    const p = propName(obj);
    if (p === "not") negated = !negated;
    else if (p && CHAIN_MODIFIERS.has(p)) modifiers.push(p);
    else return null; // chai-style `.to.be.equal` etc. handled separately as "opaque"
    obj = obj.object;
  }
  if (!isExpectRootCall(obj)) return null;
  return { root: obj, matcher, negated, modifiers };
}

function isNullish(n: N): boolean {
  const u = unwrap(n);
  return u.type === "NullLiteral" || (u.type === "Identifier" && u.name === "undefined");
}

/** True when the value is obviously already a boolean, in which case toBeTruthy()/toBeFalsy() is a real check. */
export function isBooleanish(n: N | undefined): boolean {
  if (!n) return false;
  const u = unwrap(n);
  switch (u.type) {
    case "BooleanLiteral": return true;
    case "UnaryExpression": return u.operator === "!";
    case "BinaryExpression": return ["==", "===", "!=", "!==", "<", ">", "<=", ">=", "in", "instanceof"].includes(u.operator);
    case "LogicalExpression": return isBooleanish(u.left) || isBooleanish(u.right);
    case "CallExpression":
    case "OptionalCallExpression": {
      const name = calleeName(u);
      return !!name && BOOL_CALL.test(name);
    }
    case "MemberExpression":
    case "OptionalMemberExpression": {
      const name = propName(u);
      return !!name && BOOL_PROP.test(name);
    }
    case "Identifier": return BOOL_PROP.test(u.name);
    default: return false;
  }
}

function classify(matcher: string, negated: boolean, subject: N | undefined, args: N[]): Category {
  // An inline snapshot that already contains its expected text is just a readable `toBe("...")`; only an empty one
  // (filled in automatically on the first run, never reviewed) is a weak assertion.
  if (INLINE_SNAPSHOT.has(matcher) && args.length > 0) return "strong";
  if (SNAPSHOT.has(matcher)) return "snapshot";
  if (!negated && MOCK_CALLED.has(matcher)) return "mock";
  if (!negated && matcher === "toBeDefined") return "weak";
  if (matcher === "toBeTruthy" || matcher === "toBeFalsy") return isBooleanish(subject) ? "strong" : "weak";
  if (negated && (matcher === "toBeNull" || matcher === "toBeUndefined")) return "weak";
  if (negated && ["toBe", "toEqual", "toStrictEqual"].includes(matcher) && args.length === 1 && isNullish(args[0])) return "weak";
  return "strong";
}

export interface ExtractOptions {
  /** Names of functions known (from this file) to contain assertions, and likely test helpers imported from other files. */
  assertingHelpers?: Set<string>;
  /** Local names of namespace imports from test-helper modules (`import * as h from "./test-utils"`). */
  assertingNamespaces?: Set<string>;
}

/** All assertions found anywhere inside `body` (including nested callbacks such as waitFor(() => expect(...))). */
export function extractEvents(body: N, opts: ExtractOptions = {}): AssertEvent[] {
  const events: AssertEvent[] = [];
  const coveredRoots = new Set<number>();
  const helpers = opts.assertingHelpers ?? new Set<string>();
  const namespaces = opts.assertingNamespaces ?? new Set<string>();
  walk(body, (n, parent) => {
    if (!isCall(n)) return;
    const m = parseMatcherCall(n);
    if (m) {
      coveredRoots.add(m.root.start);
      const subject = m.root.arguments[0] as N | undefined;
      events.push({
        kind: "matcher", matcher: m.matcher, negated: m.negated, modifiers: m.modifiers,
        category: classify(m.matcher, m.negated, subject, n.arguments), line: n.loc.start.line, node: n, subject, args: n.arguments,
      });
      return;
    }
    if (isExpectRootCall(n)) {
      // expect(x).to.be.ok style (chai) or anything else we cannot parse: count as a strong, opaque assertion.
      if (!coveredRoots.has(n.start) && parent && isMember(parent) && parent.object === n) {
        events.push({ kind: "opaque", matcher: "expect-chain", negated: false, modifiers: [], category: "strong", line: n.loc.start.line, node: n, args: [] });
      }
      return;
    }
    const c = n.callee;
    // expect.assertions(n) / expect.hasAssertions() / expect.fail()
    if (isMember(c) && c.object.type === "Identifier" && c.object.name === "expect") {
      const p = propName(c);
      if (p === "assertions" || p === "hasAssertions" || p === "fail") {
        events.push({ kind: "opaque", matcher: `expect.${p}`, negated: false, modifiers: [], category: "strong", line: n.loc.start.line, node: n, args: n.arguments });
      }
      return;
    }
    // assert(x) / assert.equal(a, b) / assert.ok(x)
    if (c.type === "Identifier" && c.name === "assert") {
      events.push({ kind: "assert-fn", matcher: "assert", negated: false, modifiers: [], category: "strong", line: n.loc.start.line, node: n, args: n.arguments });
      return;
    }
    if (isMember(c) && c.object.type === "Identifier" && c.object.name === "assert") {
      events.push({ kind: "assert-fn", matcher: propName(c) ?? "assert", negated: false, modifiers: [], category: "strong", line: n.loc.start.line, node: n, args: n.arguments });
      return;
    }
    const name = calleeName(n);
    if (!name) return;
    if (isMember(c) && c.object.type === "Identifier" && namespaces.has(c.object.name)) {
      events.push({ kind: "opaque", matcher: name, negated: false, modifiers: [], category: "strong", line: n.loc.start.line, node: n, args: n.arguments });
      return;
    }
    if (name === "fail" || name === "should" || ASSERT_NAME.test(name) || TL_QUERY.test(name) || helpers.has(name)) {
      events.push({ kind: "opaque", matcher: name, negated: false, modifiers: [], category: "strong", line: n.loc.start.line, node: n, args: n.arguments });
    }
  });
  return events;
}

// ---------------------------------------------------------------- tautologies

function isPure(n: N): boolean {
  let pure = true;
  walk(n, (x) => {
    if (["CallExpression", "OptionalCallExpression", "NewExpression", "UpdateExpression", "AssignmentExpression", "AwaitExpression", "YieldExpression", "TaggedTemplateExpression"].includes(x.type)) {
      pure = false;
      return false;
    }
  });
  return pure;
}

function canon(src: string, n: N): string {
  return src.slice(n.start, n.end).replace(/\s+/g, "").replace(/['"`]/g, "'");
}

/** Always truthy no matter what the program does (literals, arrays, objects, functions). */
function constantTruthiness(n: N): boolean | null {
  const u = unwrap(n);
  switch (u.type) {
    case "BooleanLiteral": return u.value;
    case "NumericLiteral": return u.value !== 0;
    case "StringLiteral": return u.value.length > 0;
    case "NullLiteral": return false;
    case "TemplateLiteral": return u.expressions.length === 0 ? u.quasis.map((q: N) => q.value.cooked).join("").length > 0 : null;
    case "ArrayExpression":
    case "ObjectExpression":
    case "ArrowFunctionExpression":
    case "FunctionExpression":
    case "ClassExpression": return true;
    default: return null;
  }
}

/** Reason string when the assertion can never fail, otherwise null. */
export function tautologyReason(e: AssertEvent, src: string): string | null {
  if (e.negated || e.modifiers.length > 0) return null;
  const a = e.subject;
  if (e.kind === "matcher" && a) {
    if (["toBe", "toEqual", "toStrictEqual"].includes(e.matcher) && e.args.length === 1) {
      const b = e.args[0];
      if (isPure(a) && isPure(b) && canon(src, a) === canon(src, b)) {
        return `expect(${src.slice(a.start, a.end)}).${e.matcher}(${src.slice(b.start, b.end)}) compares a value with itself`;
      }
    }
    const t = constantTruthiness(a);
    if (e.matcher === "toBeTruthy" && t === true) return "asserts that a literal value is truthy";
    if (e.matcher === "toBeFalsy" && t === false) return "asserts that a literal falsy value is falsy";
    if (e.matcher === "toBeDefined" && t !== null && unwrap(a).type !== "NullLiteral") return "asserts that a literal value is defined";
  }
  if (e.kind === "assert-fn") {
    if (["equal", "strictEqual", "deepEqual", "deepStrictEqual", "equals"].includes(e.matcher) && e.args.length >= 2) {
      const [a1, b1] = e.args;
      if (isPure(a1) && isPure(b1) && canon(src, a1) === canon(src, b1)) {
        return `assert.${e.matcher}(${src.slice(a1.start, a1.end)}, ...) compares a value with itself`;
      }
    }
    if ((e.matcher === "assert" || e.matcher === "ok") && e.args.length >= 1 && constantTruthiness(e.args[0]) === true) {
      return "asserts that a literal value is truthy";
    }
  }
  return null;
}
