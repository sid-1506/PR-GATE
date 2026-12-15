describe("swallowed errors", () => {
  it("empty catch around an assertion", async () => {
    try {
      const r = await run("bad");
      expect(r).toBe("ok");
    } catch (e) {} // FLAG: swallowed-error
  });

  it("catch that only logs", async () => {
    try {
      await run("bad");
      expect(await state()).toBe(1);
    } catch (e) { // FLAG: swallowed-error
      console.log("failed", e);
    }
  });

  it("catch without binding", async () => {
    try {
      assert.equal(await run("bad"), 3);
    } catch { // FLAG: swallowed-error
      // ignore
    }
  });
});
