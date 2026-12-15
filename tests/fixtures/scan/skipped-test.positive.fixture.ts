describe("skips", () => {
  it.skip("is skipped", () => { // FLAG: skipped-test
    expect(1).toBe(2);
  });
  xit("is xit", () => { // FLAG: skipped-test
    expect(1).toBe(2);
  });
  test.skip("is test.skip", async () => { // FLAG: skipped-test
    expect(1).toBe(2);
  });
  it.todo("write this later"); // FLAG: skipped-test
  test.todo("and this"); // FLAG: skipped-test
  it.skip.each([1, 2])("each skipped %s", (n) => { // FLAG: skipped-test
    expect(n).toBe(3);
  });
});

describe.skip("whole suite disabled", () => { // FLAG: skipped-test
  it("inner test is not flagged separately", () => {
    expect(1).toBe(2);
  });
});

xdescribe("old style suite skip", () => { // FLAG: skipped-test
  it("inner", () => {
    expect(1).toBe(2);
  });
});
