describe("try/catch that is fine", () => {
  it("asserts on the error", async () => {
    try {
      await run("bad");
    } catch (e) {
      expect(e).toBeInstanceOf(TypeError);
    }
  });
  it("rethrows", async () => {
    try {
      expect(await run("x")).toBe(1);
    } catch (e) {
      throw e;
    }
  });
  it("captures the error to assert later", async () => {
    let err: unknown;
    try {
      await run("bad");
    } catch (e) {
      err = e;
    }
    expect(err).toBeDefined();
    expect((err as Error).message).toBe("bad");
  });
  it("fail() in the catch", async () => {
    try {
      expect(await run("x")).toBe(1);
    } catch (e) {
      fail("should not throw");
    }
  });
  it("cleanup swallow with no assertion inside the try", async () => {
    expect(await run("x")).toBe(1);
    try {
      fs.rmSync(tmp, { recursive: true });
    } catch {}
  });
});
