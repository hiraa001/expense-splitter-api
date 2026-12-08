import { describe, expect, it } from "vitest";
import { allocate, formatMinor } from "../src/domain/money.js";
import { computeShares, SplitError } from "../src/domain/splits.js";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

describe("allocate (largest remainder)", () => {
  it("splits 10.00 three ways as 3.34 + 3.33 + 3.33", () => {
    expect(allocate(1000, [1, 1, 1])).toEqual([334, 333, 333]);
  });

  it("gives leftover pennies to the largest remainders, not just the first entries", () => {
    // 1.00 at 33.33% / 33.33% / 33.34%  ->  33.33 / 33.33 / 33.34 pennies
    expect(allocate(100, [3333, 3333, 3334])).toEqual([33, 33, 34]);
  });

  it("always adds back up to the total", () => {
    for (let total = 1; total <= 500; total += 7) {
      for (const weights of [
        [1, 1, 1],
        [1, 2, 3, 4],
        [7, 0, 13],
        [1, 1, 1, 1, 1, 1, 1],
      ]) {
        expect(sum(allocate(total, weights))).toBe(total);
      }
    }
  });

  it("is deterministic and never gives a zero weight anything", () => {
    expect(allocate(5, [0, 1, 1])).toEqual([0, 3, 2]);
  });

  it("rejects bad input", () => {
    expect(() => allocate(10.5, [1])).toThrow(RangeError);
    expect(() => allocate(10, [])).toThrow(RangeError);
    expect(() => allocate(10, [0, 0])).toThrow(RangeError);
    expect(() => allocate(10, [-1, 2])).toThrow(RangeError);
  });
});

describe("computeShares", () => {
  it("equal: splits among the chosen members only", () => {
    expect(computeShares(1001, { type: "equal", memberIds: [4, 7] })).toEqual([
      { memberId: 4, amount: 501 },
      { memberId: 7, amount: 500 },
    ]);
  });

  it("exact: accepts shares that add up", () => {
    const shares = computeShares(4500, {
      type: "exact",
      shares: [
        { memberId: 1, amount: 2000 },
        { memberId: 2, amount: 2500 },
      ],
    });
    expect(shares.map((s) => s.amount)).toEqual([2000, 2500]);
  });

  it("exact: rejects shares that do not add up", () => {
    expect(() =>
      computeShares(4500, {
        type: "exact",
        shares: [{ memberId: 1, amount: 4499 }],
      }),
    ).toThrow(/add up to 4499/);
  });

  it("percentage: rounds to pennies and keeps the total", () => {
    const shares = computeShares(999, {
      type: "percentage",
      shares: [
        { memberId: 1, percent: 33.33 },
        { memberId: 2, percent: 33.33 },
        { memberId: 3, percent: 33.34 },
      ],
    });
    expect(sum(shares.map((s) => s.amount))).toBe(999);
    expect(shares.map((s) => s.amount)).toEqual([333, 333, 333]);
  });

  it("percentage: rejects totals other than 100%", () => {
    expect(() =>
      computeShares(1000, {
        type: "percentage",
        shares: [
          { memberId: 1, percent: 50 },
          { memberId: 2, percent: 40 },
        ],
      }),
    ).toThrow("Percentages add up to 90.00%, not 100%");
  });

  it("percentage: rejects more than 2 decimals", () => {
    expect(() =>
      computeShares(1000, {
        type: "percentage",
        shares: [
          { memberId: 1, percent: 33.333 },
          { memberId: 2, percent: 66.667 },
        ],
      }),
    ).toThrow(SplitError);
  });

  it("rejects the same member twice", () => {
    expect(() => computeShares(1000, { type: "equal", memberIds: [1, 1] })).toThrow(
      /more than once/,
    );
  });
});

describe("formatMinor", () => {
  it("formats pennies as currency", () => {
    expect(formatMinor(123456)).toBe("£1,234.56");
    expect(formatMinor(-50, "EUR")).toBe("-€0.50");
  });
});
