import { describe, expect, it } from "vitest";
import {
  computeBalances,
  EXACT_SEARCH_LIMIT,
  greedy,
  settleUp,
  type Transfer,
} from "../src/domain/settle.js";

const people = (...balances: number[]) =>
  balances.map((balance, i) => ({ memberId: i + 1, balance }));

/** Applies the transfers and checks that everyone ends at exactly zero. */
function expectSettles(balances: { memberId: number; balance: number }[], transfers: Transfer[]) {
  const left = new Map(balances.map((b) => [b.memberId, b.balance]));
  for (const t of transfers) {
    expect(t.amount).toBeGreaterThan(0);
    expect(Number.isInteger(t.amount)).toBe(true);
    left.set(t.from, left.get(t.from)! + t.amount);
    left.set(t.to, left.get(t.to)! - t.amount);
  }
  expect([...left.values()].every((v) => v === 0)).toBe(true);
}

describe("computeBalances", () => {
  it("paid minus share, adjusted by payments, and adds up to zero", () => {
    const balances = computeBalances(
      [1, 2, 3],
      [
        {
          paidBy: 1,
          amount: 900,
          shares: [
            { memberId: 1, amount: 300 },
            { memberId: 2, amount: 300 },
            { memberId: 3, amount: 300 },
          ],
        },
        {
          paidBy: 2,
          amount: 300,
          shares: [
            { memberId: 2, amount: 150 },
            { memberId: 3, amount: 150 },
          ],
        },
      ],
      [{ fromMemberId: 3, toMemberId: 1, amount: 100 }],
    );
    expect(balances.map((b) => b.balance)).toEqual([500, -150, -350]);
    expect(balances.reduce((s, b) => s + b.balance, 0)).toBe(0);
    expect(balances[2]).toMatchObject({
      paid: 0,
      share: 450,
      sent: 100,
      received: 0,
    });
  });

  it("throws on a member that is not in the group", () => {
    expect(() => computeBalances([1], [{ paidBy: 9, amount: 1, shares: [] }])).toThrow(
      /Unknown member 9/,
    );
  });
});

describe("settleUp", () => {
  it("returns nothing when everyone is even", () => {
    expect(settleUp(people(0, 0, 0))).toEqual([]);
  });

  it("one debtor, one creditor: one transfer", () => {
    expect(settleUp(people(500, -500))).toEqual([{ from: 2, to: 1, amount: 500 }]);
  });

  it("settles a classic three-person trip in two transfers", () => {
    const balances = people(2000, -500, -1500);
    const transfers = settleUp(balances);
    expect(transfers).toHaveLength(2);
    expectSettles(balances, transfers);
  });

  it("matches people whose debts cancel out exactly", () => {
    const balances = people(500, 300, -500, -300);
    expect(settleUp(balances)).toEqual([
      { from: 3, to: 1, amount: 500 },
      { from: 4, to: 2, amount: 300 },
    ]);
  });

  it("beats greedy when there are hidden zero-sum groups", () => {
    // +6, -3, +4, -3, -4 hides two groups: {+4, -4} and {+6, -3, -3}.
    // Greedy pairs the biggest amounts (+6 with -4) and needs 4 transfers; the best is 3.
    const balances = people(600, -300, 400, -300, -400);
    expect(greedy(balances)).toHaveLength(4);
    const best = settleUp(balances);
    expect(best).toHaveLength(3);
    expect(best).toContainEqual({ from: 5, to: 3, amount: 400 });
    expectSettles(balances, best);
  });

  it("uses at most n - 1 transfers on random groups, and always settles", () => {
    let seed = 42;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
    for (let round = 0; round < 200; round++) {
      const n = 2 + Math.floor(random() * 9);
      const values = Array.from({ length: n - 1 }, () => Math.floor(random() * 20001) - 10000);
      values.push(-values.reduce((a, b) => a + b, 0));
      const balances = people(...values);
      const transfers = settleUp(balances);
      expectSettles(balances, transfers);
      const nonZero = values.filter((v) => v !== 0).length;
      expect(transfers.length).toBeLessThanOrEqual(Math.max(0, nonZero - 1));
      expect(transfers.length).toBeLessThanOrEqual(greedy(balances).length);
    }
  });

  it("falls back to greedy for large groups and still settles", () => {
    const n = EXACT_SEARCH_LIMIT + 4;
    const values = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? 100 + i : -(100 + i - 1)));
    values[n - 1]! -= values.reduce((a, b) => a + b, 0);
    const balances = people(...values);
    const transfers = settleUp(balances);
    expectSettles(balances, transfers);
    expect(transfers.length).toBeLessThanOrEqual(n - 1);
  });

  it("refuses balances that do not add up to zero", () => {
    expect(() => settleUp(people(100, -99))).toThrow(/add up to zero/);
  });
});
