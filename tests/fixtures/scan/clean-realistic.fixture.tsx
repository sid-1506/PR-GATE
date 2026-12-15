// Realistic, well-written tests: nothing here may be flagged by any rule.
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { Counter } from "./Counter";
import { add } from "./math";

describe("add", () => {
  it.each([[1, 2, 3], [0, 0, 0]])("adds %i + %i", (a, b, sum) => {
    expect(add(a, b)).toBe(sum);
  });
  it("throws on NaN", () => {
    expect(() => add(NaN, 1)).toThrow("NaN");
  });
});

describe("Counter", () => {
  const onChange = vi.fn();
  beforeEach(() => onChange.mockClear());

  it("increments and reports the new value", () => {
    render(<Counter onChange={onChange} />);
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("fetches data", async () => {
    const data = await load();
    expect(data).toBeDefined();
    expect(data.items).toHaveLength(2);
  });
});
