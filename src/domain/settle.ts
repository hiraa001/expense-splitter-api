export interface ExpenseForBalance {
  paidBy: number;
  amount: number;
  shares: { memberId: number; amount: number }[];
}

export interface PaymentForBalance {
  fromMemberId: number;
  toMemberId: number;
  amount: number;
}

export interface MemberBalance {
  memberId: number;
  paid: number;
  share: number;
  sent: number;
  received: number;
  /** Positive: the group owes this member. Negative: this member owes the group. */
  balance: number;
}

export interface Transfer {
  from: number;
  to: number;
  amount: number;
}

/** Net position of every member. The balances of a group always add up to zero. */
export function computeBalances(
  memberIds: readonly number[],
  expenses: readonly ExpenseForBalance[],
  payments: readonly PaymentForBalance[] = [],
): MemberBalance[] {
  const rows = new Map<number, MemberBalance>(
    memberIds.map((memberId) => [
      memberId,
      { memberId, paid: 0, share: 0, sent: 0, received: 0, balance: 0 },
    ]),
  );
  const row = (id: number): MemberBalance => {
    const found = rows.get(id);
    if (!found) throw new Error(`Unknown member ${id}`);
    return found;
  };

  for (const expense of expenses) {
    row(expense.paidBy).paid += expense.amount;
    for (const share of expense.shares) row(share.memberId).share += share.amount;
  }
  for (const payment of payments) {
    row(payment.fromMemberId).sent += payment.amount;
    row(payment.toMemberId).received += payment.amount;
  }
  for (const r of rows.values()) r.balance = r.paid - r.share + r.sent - r.received;
  return [...rows.values()];
}

/** Above this many people with a non-zero balance the exact search is skipped. */
export const EXACT_SEARCH_LIMIT = 16;

/**
 * Who pays whom, with as few transfers as possible.
 *
 * A group of k people whose balances add up to zero can always be settled in
 * k - 1 transfers. So the fewest transfers overall is
 *   (people with a non-zero balance) - (largest number of separate zero-sum groups).
 * For up to EXACT_SEARCH_LIMIT people that partition is found exactly with a
 * bitmask search (2^n states); above that the greedy method is used, which is
 * never worse than n - 1 transfers.
 */
export function settleUp(balances: readonly { memberId: number; balance: number }[]): Transfer[] {
  const total = balances.reduce((sum, b) => sum + b.balance, 0);
  if (total !== 0) throw new Error(`Balances must add up to zero, got ${total}`);

  const open = balances
    .filter((b) => b.balance !== 0)
    .map((b) => ({ memberId: b.memberId, balance: b.balance }))
    .sort((a, b) => a.memberId - b.memberId);

  const groups = open.length <= EXACT_SEARCH_LIMIT ? zeroSumPartition(open) : [open];
  return groups.flatMap(greedy);
}

type Person = { memberId: number; balance: number };

const byLargest = (a: Person, b: Person) => b.balance - a.balance || a.memberId - b.memberId;

/** Pays the biggest debt to the biggest credit until everyone is at zero. */
export function greedy(people: readonly Person[]): Transfer[] {
  const creditors = people.filter((p) => p.balance > 0).map((p) => ({ ...p }));
  const debtors = people.filter((p) => p.balance < 0).map((p) => ({ ...p, balance: -p.balance }));
  const transfers: Transfer[] = [];

  for (;;) {
    creditors.sort(byLargest);
    debtors.sort(byLargest);
    const creditor = creditors[0];
    const debtor = debtors[0];
    if (!creditor || !debtor) break;
    const amount = Math.min(creditor.balance, debtor.balance);
    transfers.push({ from: debtor.memberId, to: creditor.memberId, amount });
    creditor.balance -= amount;
    debtor.balance -= amount;
    if (creditor.balance === 0) creditors.shift();
    if (debtor.balance === 0) debtors.shift();
  }
  return transfers;
}

/**
 * Splits people into the largest possible number of groups whose balances each
 * add up to zero. dp[mask] = the most zero-sum groups the people in `mask` can be cut into.
 */
function zeroSumPartition(people: readonly Person[]): Person[][] {
  const n = people.length;
  if (n === 0) return [];
  const size = 1 << n;
  const sum = new Float64Array(size);
  const dp = new Int32Array(size);
  const removed = new Int8Array(size);

  for (let mask = 1; mask < size; mask++) {
    const lowest = 31 - Math.clz32(mask & -mask);
    sum[mask] = (sum[mask & (mask - 1)] ?? 0) + (people[lowest]?.balance ?? 0);
    let best = -1;
    for (let i = 0; i < n; i++) {
      if ((mask & (1 << i)) === 0) continue;
      const candidate = dp[mask ^ (1 << i)] ?? 0;
      if (candidate > best) {
        best = candidate;
        removed[mask] = i;
      }
    }
    dp[mask] = best + (sum[mask] === 0 ? 1 : 0);
  }

  // Walk back from everyone to no one. Each time the remaining set adds up to
  // zero, the people dropped since the previous zero point form one group.
  const groups: Person[][] = [];
  let current: Person[] = [];
  let mask = size - 1;
  while (mask !== 0) {
    if (sum[mask] === 0 && current.length > 0) {
      groups.push(current);
      current = [];
    }
    const i = removed[mask] ?? 0;
    const person = people[i];
    if (person) current.push(person);
    mask ^= 1 << i;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}
