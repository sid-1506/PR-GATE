describe("snapshots", () => {
  it("only a snapshot", () => {
    expect(render()).toMatchSnapshot(); // FLAG: snapshot-only
  });
  it("an EMPTY inline snapshot is filled in by the runner, nobody reviewed it", () => {
    expect(render()).toMatchInlineSnapshot(); // FLAG: snapshot-only
  });
  it("several snapshots and nothing else", () => {
    expect(a()).toMatchSnapshot(); // FLAG: snapshot-only
    expect(b()).toMatchSnapshot();
  });
});
