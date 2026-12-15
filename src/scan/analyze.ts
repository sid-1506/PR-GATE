import { N, isCall, isMember, parseSource, propName, walk } from "./ast.js";
import { AssertEvent, extractEvents, tautologyReason } from "./assertions.js";
import { FileScan, Flag, RuleId } from "./types.js";

const TEST_ROOTS = new Set(["it", "test", "specify"]);
const SUITE_ROOTS = new Set(["describe", "suite", "context"]);
const X_TEST = new Set(["xit", "xtest"]);
const X_SUITE = new Set(["xdescribe", "xcontext"]);
const F_ROOTS = new Set(["fit", "fdescribe"]);
const TEST_PROPS = new Set(["only", "concurrent", "sequential", "each", "for", "fails", "skip", "todo", "skipIf", "runIf", "serial", "parallel", "fixme", "slow", "failing"]);
const SUITE_PROPS = new Set([...TEST_PROPS, "configure"]);
/** Relative imports from modules that look like test helpers: a call to them may well contain the assertion. */
const HELPER_PATH = /(^|\/)(tests?|__tests__|testing|test-?utils?|test-?helpers?|helpers?|fixtures?|mocks?|setup|support|harness|e2e)([\/.\-_]|$)|test-?(utils?|helpers?|setup)/i;

interface TestCall {
  node: N;
  kind: "test" | "suite";
  name: string;
  line: number;
  fn: N | null;
  /** The test's body is a reference like `it("x", someFn)` which we cannot see into. */
  opaqueFn: boolean;
  skip: boolean;
  todo: boolean;
  modifierText: string;
}

function calleeShape(callee: N): { root: string; props: string[] } | null {
  const props: string[] = [];
  let cur = callee;
  for (;;) {
    if (cur.type === "Identifier") return { root: cur.name, props: props.reverse() };
    if (isMember(cur)) {
      const p = propName(cur);
      if (!p) return null;
      props.push(p);
      cur = cur.object;
    } else if (isCall(cur)) cur = cur.callee;
    else if (cur.type === "TaggedTemplateExpression") cur = cur.tag;
    else return null;
  }
}

function nameOf(arg: N, src: string): string {
  if (arg.type === "StringLiteral") return arg.value;
  if (arg.type === "TemplateLiteral" && arg.expressions.length === 0) return arg.quasis.map((q: N) => q.value.cooked).join("");
  return src.slice(arg.start, arg.end);
}

function asTestCall(n: N, src: string): TestCall | null {
  if (!isCall(n) || n.arguments.length === 0) return null;
  const shape = calleeShape(n.callee);
  if (!shape) return null;
  let { root, props } = shape;
  let kind: "test" | "suite";
  let skip = false;
  if (X_TEST.has(root)) { kind = "test"; skip = true; }
  else if (X_SUITE.has(root)) { kind = "suite"; skip = true; }
  else if (F_ROOTS.has(root)) { kind = root === "fit" ? "test" : "suite"; }
  else if (SUITE_ROOTS.has(root)) kind = "suite";
  else if (TEST_ROOTS.has(root)) {
    if (props[0] === "describe") { kind = "suite"; props = props.slice(1); }
    else kind = "test";
  } else return null;
  const allowed = kind === "suite" ? SUITE_PROPS : TEST_PROPS;
  if (!props.every((p) => allowed.has(p))) return null;
  skip = skip || props.includes("skip") || props.includes("fixme");
  const todo = props.includes("todo");
  const first = n.arguments[0] as N;
  const fnArgs = (n.arguments as N[]).slice(1).filter((a) => a.type === "ArrowFunctionExpression" || a.type === "FunctionExpression");
  const fn = fnArgs.length ? fnArgs[fnArgs.length - 1] : null;
  const refArg = (n.arguments as N[]).slice(1).some((a) => a.type === "Identifier" || (isMember(a) && !fn));
  const stringName = first.type === "StringLiteral" || (first.type === "TemplateLiteral");
  if (!fn && !refArg && !((skip || todo) && stringName)) return null;
  if (!stringName && !(first.type === "Identifier" || first.type === "BinaryExpression" || isMember(first) || first.type === "CallExpression")) return null;
  if (kind === "suite" && !fn && !(skip || todo)) return null;
  return {
    node: n, kind, name: nameOf(first, src), line: n.loc.start.line, fn,
    opaqueFn: !fn && refArg, skip, todo, modifierText: [root, ...props].join("."),
  };
}

function fileHelpers(ast: N, src: string): { helpers: Set<string>; namespaces: Set<string> } {
  const namedFns = new Map<string, N[]>();
  const add = (name: string | null, fn: N) => { if (name) namedFns.set(name, [...(namedFns.get(name) ?? []), fn]); };
  const helpers = new Set<string>();
  const namespaces = new Set<string>();
  walk(ast, (n) => {
    if (n.type === "FunctionDeclaration" && n.id) add(n.id.name, n);
    else if (n.type === "VariableDeclarator" && n.id.type === "Identifier" && n.init && (n.init.type === "ArrowFunctionExpression" || n.init.type === "FunctionExpression")) add(n.id.name, n.init);
    else if ((n.type === "ObjectMethod" || n.type === "ClassMethod") && n.key.type === "Identifier") add(n.key.name, n);
    else if (n.type === "ObjectProperty" && n.key.type === "Identifier" && (n.value.type === "ArrowFunctionExpression" || n.value.type === "FunctionExpression")) add(n.key.name, n.value);
    else if (n.type === "ImportDeclaration") {
      const from: string = n.source.value;
      if (/^\.{1,2}\//.test(from) && HELPER_PATH.test(from)) {
        for (const s of n.specifiers) {
          if (s.type === "ImportNamespaceSpecifier") namespaces.add(s.local.name);
          else helpers.add(s.local.name);
        }
      }
    }
  });
  // A function counts as an assertion helper when it contains an assertion, directly or via another helper.
  for (let i = 0; i < 6; i++) {
    let changed = false;
    for (const [name, fns] of namedFns) {
      if (helpers.has(name)) continue;
      if (fns.some((f) => extractEvents(f.body ?? f, { assertingHelpers: helpers, assertingNamespaces: namespaces }).length > 0)) {
        helpers.add(name);
        changed = true;
      }
    }
    if (!changed) break;
  }
  void src;
  return { helpers, namespaces };
}

function handlerSwallows(handler: N): boolean {
  const body: N[] = handler.body.body;
  return body.every((s) => {
    if (s.type === "EmptyStatement") return true;
    if (s.type === "ReturnStatement") return !s.argument;
    if (s.type === "ExpressionStatement" && isCall(s.expression)) {
      const c = s.expression.callee;
      return isMember(c) && c.object.type === "Identifier" && c.object.name === "console";
    }
    return false;
  });
}


export interface AnalyzeOptions {
  /** 1-based line numbers added/changed by the PR. `null`/omitted = analyse every test in the file. */
  addedLines?: Set<number> | null;
}

export function analyzeSource(code: string, file: string, opts: AnalyzeOptions = {}): FileScan {
  const result: FileScan = { file, testsFound: 0, newTests: 0, testsAnalyzed: 0, testsSkipped: 0, testsUninspectable: 0, flags: [], tests: [] };
  let ast: N;
  try {
    ast = parseSource(code, file);
  } catch (e) {
    result.parseError = (e as Error).message.split("\n")[0];
    return result;
  }
  const inScope = (line: number) => !opts.addedLines || opts.addedLines.has(line);
  const { helpers, namespaces } = fileHelpers(ast, code);
  const extractOpts = { assertingHelpers: helpers, assertingNamespaces: namespaces };

  const calls: TestCall[] = [];
  walk(ast, (n) => {
    const t = asTestCall(n, code);
    if (t) calls.push(t);
  });
  const skippedSuites = calls.filter((c) => c.kind === "suite" && (c.skip || c.todo));
  const flag = (rule: RuleId, line: number, reason: string, t: TestCall) => {
    if (result.flags.some((f) => f.rule === rule && f.line === line && f.testLine === t.line)) return;
    result.flags.push({ file, line, rule, reason: reason, test: t.name, testLine: t.line });
  };

  for (const t of calls) {
    const inSkippedSuite = skippedSuites.some((s) => s !== t && s.node.start <= t.node.start && t.node.end <= s.node.end);
    if (t.kind === "test") {
      result.testsFound++;
      if (!inScope(t.line)) continue;
      result.newTests++;
    } else if (!inScope(t.line)) continue;

    if (t.skip || t.todo) {
      if (t.kind === "test") { result.testsSkipped++; result.tests.push({ name: t.name, line: t.line, status: "skipped", assertions: [] }); }
      if (!inSkippedSuite) {
        flag("skipped-test", t.line, t.todo
          ? `\`${t.modifierText}\` is a placeholder: there is no test body, so nothing is checked`
          : `\`${t.modifierText}\` disables ${t.kind === "suite" ? "every test in this suite" : "this test"}; it never runs`, t);
      }
      continue;
    }
    if (t.kind === "suite") continue;
    if (inSkippedSuite) { result.testsSkipped++; result.tests.push({ name: t.name, line: t.line, status: "skipped", assertions: [] }); continue; }
    if (!t.fn) { result.testsUninspectable++; result.tests.push({ name: t.name, line: t.line, status: "uninspectable", assertions: [] }); continue; }
    result.testsAnalyzed++;
    const events = analyzeTest(t, code, extractOpts, flag);
    result.tests.push({
      name: t.name, line: t.line, status: "analysed",
      assertions: events.map((e) => ({ line: e.line, matcher: e.matcher, negated: e.negated, category: e.category, kind: e.kind })),
    });
  }
  result.flags.sort((a, b) => a.line - b.line || a.rule.localeCompare(b.rule));
  return result;
}

function analyzeTest(
  t: TestCall, src: string, opts: Parameters<typeof extractEvents>[1],
  flag: (rule: RuleId, line: number, reason: string, t: TestCall) => void,
): AssertEvent[] {
  const fn = t.fn!;
  const events = extractEvents(fn.body, opts);
  const hasDone = (fn.params as N[]).some((p) => p.type === "Identifier" && p.name === "done");

  if (events.length === 0 && !hasDone) {
    flag("no-assertion", t.line, "no expect/assert anywhere in this test, so it can only fail if the code throws", t);
  } else if (events.length > 0) {
    const cats = new Set(events.map((e) => e.category));
    const names = (es: AssertEvent[]) => [...new Set(es.map((e) => (e.negated ? "not." : "") + e.matcher))].join(", ");
    if (cats.size === 1) {
      const first = events[0];
      if (cats.has("weak")) {
        flag("weak-matcher-only", first.line, `every assertion is a presence check (${names(events)}); it passes for almost any value`, t);
      } else if (cats.has("snapshot")) {
        flag("snapshot-only", first.line, "the only assertion is a snapshot; it passes whenever the output is unchanged and is rewritten by `-u`", t);
      } else if (cats.has("mock")) {
        flag("mock-called-only", first.line, `only checks that a mock was called (${names(events)}), not with what or what came back`, t);
      }
    }
    for (const e of events) {
      const why = tautologyReason(e, src);
      if (why) flag("tautology", e.line, `${why}; it can never fail`, t);
    }
  }

  // try/catch that eats the failure of an assertion placed inside the try block
  walk(fn.body, (n) => {
    if (n.type !== "TryStatement" || !n.handler) return;
    if (!handlerSwallows(n.handler)) return;
    if (extractEvents(n.block, opts).length === 0) return;
    flag("swallowed-error", n.handler.loc.start.line, "the catch block ignores the error, so a failing assertion inside the try block is silently swallowed", t);
  });
  return events;
}

