describe("not tautologies", () => {
  it("different values", () => {
    expect(compute()).toBe(expected);
  });
  it("calls can differ between evaluations", () => {
    expect(next()).toBe(next());
  });
  it("negated", () => {
    expect(x).not.toBe(x);
  });
  it("literal against another literal", () => {
    expect(compute()).toBe(1);
  });
  it("strings with same text but different value", () => {
    expect(a.b).toBe(a.c);
  });
  it("assert.equal with different args", () => {
    assert.equal(compute(), 1);
  });
});
