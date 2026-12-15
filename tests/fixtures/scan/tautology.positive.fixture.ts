import assert from "node:assert";

describe("tautologies", () => {
  it("value against itself", () => {
    const value = compute();
    expect(value).toBe(value); // FLAG: tautology
  });
  it("member chain against itself", () => {
    expect(result.items.length).toEqual(result.items.length); // FLAG: tautology
  });
  it("literal against itself", () => {
    expect(true).toBe(true); // FLAG: tautology
  });
  it("number against itself", () => {
    expect(42).toStrictEqual(42); // FLAG: tautology
  });
  it("literal truthy", () => {
    expect(true).toBeTruthy(); // FLAG: tautology
  });
  it("literal object is always defined", () => {
    expect({ a: 1 }).toBeDefined(); // FLAG: tautology, weak-matcher-only
  });
  it("assert.strictEqual with itself", () => {
    assert.strictEqual(x, x); // FLAG: tautology
  });
  it("assert(true)", () => {
    assert(true); // FLAG: tautology
  });
  it("tautology next to a real assertion is still flagged", () => {
    expect(compute()).toBe(1);
    expect(flag).toBe(flag); // FLAG: tautology
  });
});
