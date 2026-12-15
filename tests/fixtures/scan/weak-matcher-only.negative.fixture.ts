describe("assertions that are not weak", () => {
  it("weak plus a real assertion", () => {
    const r = build();
    expect(r).toBeDefined();
    expect(r.value).toBe(42);
  });
  it("toBeTruthy on an obviously boolean expression", async () => {
    expect(list.includes("a")).toBeTruthy();
    expect(a > b).toBeTruthy();
    expect(!x).toBeFalsy();
    expect(user.isActive).toBeTruthy();
    expect(await page.isVisible("#a")).toBeTruthy();
    expect(result.success).toBeTruthy();
  });
  it("toBeNull is specific", () => {
    expect(build()).toBeNull();
  });
  it("toBeUndefined is specific", () => {
    expect(build()).toBeUndefined();
  });
  it("not.toBe(real value) is specific", () => {
    expect(build()).not.toBe(5);
  });
  it("toBeDefined negated is toBeUndefined", () => {
    expect(build()).not.toBeDefined();
  });
  it("weak assertion next to an opaque helper assertion", () => {
    expect(build()).toBeDefined();
    assertShape(build());
  });
});
