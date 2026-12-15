import { screen, render } from "@testing-library/react";
import request from "supertest";
import assert from "node:assert";
import { runScenario } from "./test-utils";
import * as h from "../helpers/harness";
import { parse } from "./parse";

function assertOk(r: unknown) {
  expect(r).toEqual({ ok: true });
}
function wrapper(r: unknown) {
  assertOk(r);
}

describe("things that do assert", () => {
  it("uses expect", () => {
    expect(parse("a")).toEqual({ a: 1 });
  });
  it("uses expect.assertions", async () => {
    expect.assertions(1);
    await parse("a").catch(() => undefined);
  });
  it("awaits rejects", async () => {
    await expect(parse("")).rejects.toThrow("empty");
  });
  it("uses a local helper that asserts", () => {
    assertOk(parse("a"));
  });
  it("uses a helper that calls a helper that asserts", () => {
    wrapper(parse("a"));
  });
  it("uses done callback", (done) => {
    parse("a").then(() => done());
  });
  it("testing-library queries throw when nothing matches", () => {
    render(<div>hello</div>);
    screen.getByText("hello");
  });
  it("supertest .expect()", async () => {
    await request(app).get("/").expect(200);
  });
  it("node assert", () => {
    assert.equal(parse("a"), 1);
  });
  it("imported test helper may assert", async () => {
    await runScenario("login");
  });
  it("namespace import from a helpers module", () => {
    h.checkEverything();
  });
  it("test body is a reference, we cannot see into it", runSomething);
  it("chai style", () => {
    expect(parse("a")).to.be.ok;
  });
  it("type-level", () => {
    expectTypeOf<string>().toEqualTypeOf<string>();
  });
  it("assertion inside a waitFor callback", async () => {
    await waitFor(() => {
      expect(parse("a")).toBe(1);
    });
  });
});
