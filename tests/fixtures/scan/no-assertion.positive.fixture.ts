import { parse } from "./parse";

describe("parse", () => {
  it("parses input", () => { // FLAG: no-assertion
    parse("a=1");
  });

  test("async smoke test", async () => { // FLAG: no-assertion
    await parse("x");
  });

  it("empty body", () => {}); // FLAG: no-assertion

  it.each([1, 2])("each %s", (n) => { // FLAG: no-assertion
    parse(String(n));
  });

  test.only("only", () => { // FLAG: no-assertion
    parse("z");
  });

  it("expect() with no matcher asserts nothing", () => { // FLAG: no-assertion
    expect(parse("a"));
  });

  // a helper that does NOT assert must not hide the problem
  function build() {
    return parse("b");
  }
  it("calls a helper that does not assert", () => { // FLAG: no-assertion
    build();
  });
});
