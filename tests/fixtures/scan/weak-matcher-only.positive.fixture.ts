describe("weak assertions", () => {
  it("only toBeDefined", () => {
    const r = build();
    expect(r).toBeDefined(); // FLAG: weak-matcher-only
  });

  it("only toBeTruthy on an object", () => {
    expect(build()).toBeTruthy(); // FLAG: weak-matcher-only
    expect(other()).toBeDefined();
  });

  it("only not.toBeNull", () => {
    expect(build()).not.toBeNull(); // FLAG: weak-matcher-only
  });

  it("not.toBe(undefined)", async () => {
    expect(await build()).not.toBe(undefined); // FLAG: weak-matcher-only
  });

  it("toBeFalsy on a plain value", () => {
    expect(build().error).toBeFalsy(); // FLAG: weak-matcher-only
  });

  it("resolves.toBeDefined", async () => {
    await expect(build()).resolves.toBeDefined(); // FLAG: weak-matcher-only
  });
});
