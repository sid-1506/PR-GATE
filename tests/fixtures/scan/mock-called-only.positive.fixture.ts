describe("mocks", () => {
  it("only checks the logger was called", () => {
    run();
    expect(logger.info).toHaveBeenCalled(); // FLAG: mock-called-only
  });
  it("only checks the call count", () => {
    run();
    expect(save).toHaveBeenCalledTimes(2); // FLAG: mock-called-only
  });
  it("two presence checks", () => {
    run();
    expect(a).toBeCalled(); // FLAG: mock-called-only
    expect(b).toHaveBeenCalledOnce();
  });
});
