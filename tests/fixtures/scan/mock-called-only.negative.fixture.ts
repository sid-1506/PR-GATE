describe("mocks done properly", () => {
  it("checks the arguments", () => {
    run();
    expect(save).toHaveBeenCalledWith({ id: 1, name: "a" });
  });
  it("checks the call and the result", () => {
    const out = run();
    expect(save).toHaveBeenCalled();
    expect(out).toEqual({ saved: true });
  });
  it("asserts that something was NOT called", () => {
    run({ dryRun: true });
    expect(save).not.toHaveBeenCalled();
  });
});
