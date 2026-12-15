describe("snapshots with company", () => {
  it("snapshot plus a real assertion", () => {
    const out = render();
    expect(out.children).toHaveLength(3);
    expect(out).toMatchSnapshot();
  });
  it("inline snapshot with the expected text written out is a readable toBe()", () => {
    expect(render()).toMatchInlineSnapshot(`"<div />"`);
  });
  it("no snapshot at all", () => {
    expect(render()).toBe("<div />");
  });
});
