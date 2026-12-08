import { allocate } from "./money.js";

export type SplitInput =
  | { type: "equal"; memberIds: number[] }
  | { type: "exact"; shares: { memberId: number; amount: number }[] }
  | { type: "percentage"; shares: { memberId: number; percent: number }[] };

export interface Share {
  memberId: number;
  amount: number;
}

/** A split that is well-formed JSON but does not add up. Sent to clients as 422. */
export class SplitError extends Error {
  constructor(
    message: string,
    readonly path: string,
  ) {
    super(message);
    this.name = "SplitError";
  }
}

function assertUnique(ids: number[]): void {
  const seen = new Set<number>();
  for (const id of ids) {
    if (seen.has(id)) throw new SplitError(`Member ${id} appears more than once`, "split");
    seen.add(id);
  }
}

/** Percentages are accepted with up to 2 decimals and handled as basis points (1% = 100). */
function toBasisPoints(percent: number): number {
  const bp = Math.round(percent * 100);
  if (Math.abs(bp - percent * 100) > 1e-6) {
    throw new SplitError("Percentages can have at most 2 decimal places", "split.shares");
  }
  return bp;
}

/** Turns a split request into one share per member that adds up to `total` exactly. */
export function computeShares(total: number, split: SplitInput): Share[] {
  switch (split.type) {
    case "equal": {
      assertUnique(split.memberIds);
      const amounts = allocate(
        total,
        split.memberIds.map(() => 1),
      );
      return split.memberIds.map((memberId, i) => ({
        memberId,
        amount: amounts[i] ?? 0,
      }));
    }
    case "exact": {
      assertUnique(split.shares.map((s) => s.memberId));
      const sum = split.shares.reduce((acc, s) => acc + s.amount, 0);
      if (sum !== total) {
        throw new SplitError(
          `Exact shares add up to ${sum} but the expense is ${total}`,
          "split.shares",
        );
      }
      return split.shares.map((s) => ({
        memberId: s.memberId,
        amount: s.amount,
      }));
    }
    case "percentage": {
      assertUnique(split.shares.map((s) => s.memberId));
      const bps = split.shares.map((s) => toBasisPoints(s.percent));
      const sum = bps.reduce((a, b) => a + b, 0);
      if (sum !== 10_000) {
        throw new SplitError(
          `Percentages add up to ${(sum / 100).toFixed(2)}%, not 100%`,
          "split.shares",
        );
      }
      const amounts = allocate(total, bps);
      return split.shares.map((s, i) => ({
        memberId: s.memberId,
        amount: amounts[i] ?? 0,
      }));
    }
  }
}
