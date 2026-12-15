describe("not skipped", () => {
  it("is conditional, it runs on most machines", () => {
    expect(compute()).toBe(1);
  });
  it.skipIf(process.platform === "win32")("conditional skip", () => {
    expect(compute()).toBe(1);
  });
  it.runIf(process.env.CI)("conditional run", () => {
    expect(compute()).toBe(1);
  });
  test("runtime skip inside the body, other assertions exist", () => {
    test.skip(isMobile, "not on mobile");
    expect(compute()).toBe(1);
  });
  it("name mentions skip and todo", () => {
    expect(skipTodo()).toBe(1);
  });
  it.only("focused tests are a different problem", () => {
    expect(compute()).toBe(1);
  });
});
