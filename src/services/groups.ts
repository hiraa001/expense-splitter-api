import type { Db } from "../db/database.js";
import { formatMinor } from "../domain/money.js";
import { computeBalances, settleUp } from "../domain/settle.js";
import { computeShares, SplitError, type SplitInput } from "../domain/splits.js";
import { AppError } from "../http/errors.js";
import type {
  AddMemberInput,
  CreateExpenseInput,
  CreateGroupInput,
  CreatePaymentInput,
} from "../http/schemas.js";
import type { UserService } from "./users.js";

export interface Member {
  id: number;
  name: string;
  userId: number | null;
}

export interface GroupSummary {
  id: number;
  name: string;
  currency: string;
  createdBy: number;
  createdAt: string;
  memberCount: number;
}

export interface Group extends Omit<GroupSummary, "memberCount"> {
  members: Member[];
}

export interface Expense {
  id: number;
  description: string;
  amount: number;
  paidBy: number;
  splitType: SplitInput["type"];
  date: string;
  createdAt: string;
  shares: { memberId: number; amount: number }[];
}

export interface Payment {
  id: number;
  from: number;
  to: number;
  amount: number;
  date: string;
  createdAt: string;
}

interface GroupRow {
  id: number;
  name: string;
  currency: string;
  created_by: number;
  created_at: string;
}

interface ExpenseRow {
  id: number;
  description: string;
  amount: number;
  paid_by: number;
  split_type: SplitInput["type"];
  spent_on: string;
  created_at: string;
}

interface PaymentRow {
  id: number;
  from_member_id: number;
  to_member_id: number;
  amount: number;
  paid_on: string;
  created_at: string;
}

const today = () => new Date().toISOString().slice(0, 10);

const toPayment = (r: PaymentRow): Payment => ({
  id: r.id,
  from: r.from_member_id,
  to: r.to_member_id,
  amount: r.amount,
  date: r.paid_on,
  createdAt: r.created_at,
});

export class GroupService {
  constructor(
    private readonly db: Db,
    private readonly users: UserService,
  ) {}

  // ---- groups ---------------------------------------------------------

  listForUser(userId: number): GroupSummary[] {
    const rows = this.db
      .prepare(
        `SELECT g.*, (SELECT COUNT(*) FROM members x WHERE x.group_id = g.id) AS member_count
           FROM groups g
           JOIN members m ON m.group_id = g.id AND m.user_id = ?
          ORDER BY g.created_at DESC, g.id DESC`,
      )
      .all(userId) as (GroupRow & { member_count: number })[];
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      currency: r.currency,
      createdBy: r.created_by,
      createdAt: r.created_at,
      memberCount: r.member_count,
    }));
  }

  create(userId: number, input: CreateGroupInput): Group {
    const owner = this.users.get(userId);
    const names = [owner.name, ...input.members];
    const duplicate = findDuplicate(names);
    if (duplicate) throw AppError.conflict(`"${duplicate}" is in the member list twice`);

    const groupId = this.db.transaction(() => {
      const group = this.db
        .prepare("INSERT INTO groups (name, currency, created_by) VALUES (?, ?, ?) RETURNING id")
        .get(input.name, input.currency, userId) as { id: number };
      const addMember = this.db.prepare(
        "INSERT INTO members (group_id, name, user_id) VALUES (?, ?, ?)",
      );
      addMember.run(group.id, owner.name, userId);
      for (const name of input.members) addMember.run(group.id, name, null);
      return group.id;
    })();
    return this.get(groupId, userId);
  }

  /** Returns 404 (not 403) for groups the user is not in, so ids cannot be probed. */
  get(groupId: number, userId: number): Group {
    const row = this.db
      .prepare(
        `SELECT g.* FROM groups g
           JOIN members m ON m.group_id = g.id AND m.user_id = ?
          WHERE g.id = ?`,
      )
      .get(userId, groupId) as GroupRow | undefined;
    if (!row) throw AppError.notFound("Group");
    return {
      id: row.id,
      name: row.name,
      currency: row.currency,
      createdBy: row.created_by,
      createdAt: row.created_at,
      members: this.members(row.id),
    };
  }

  delete(groupId: number, userId: number): void {
    const group = this.get(groupId, userId);
    if (group.createdBy !== userId) {
      throw AppError.forbidden("Only the person who created the group can delete it");
    }
    this.db.prepare("DELETE FROM groups WHERE id = ?").run(groupId);
  }

  // ---- members --------------------------------------------------------

  private members(groupId: number): Member[] {
    return (
      this.db
        .prepare("SELECT id, name, user_id FROM members WHERE group_id = ? ORDER BY id")
        .all(groupId) as { id: number; name: string; user_id: number | null }[]
    ).map((m) => ({ id: m.id, name: m.name, userId: m.user_id }));
  }

  addMember(groupId: number, userId: number, input: AddMemberInput): Member {
    const group = this.get(groupId, userId);
    if (group.members.some((m) => m.name.toLowerCase() === input.name.toLowerCase())) {
      throw AppError.conflict(`There is already a member called "${input.name}"`);
    }
    let linkedUserId: number | null = null;
    if (input.email) {
      const user = this.users.findByEmail(input.email);
      if (!user) throw AppError.notFound("Account with that email");
      if (group.members.some((m) => m.userId === user.id)) {
        throw AppError.conflict("That account is already in this group");
      }
      linkedUserId = user.id;
    }
    const row = this.db
      .prepare("INSERT INTO members (group_id, name, user_id) VALUES (?, ?, ?) RETURNING *")
      .get(groupId, input.name, linkedUserId) as {
      id: number;
      name: string;
      user_id: number | null;
    };
    return { id: row.id, name: row.name, userId: row.user_id };
  }

  removeMember(groupId: number, userId: number, memberId: number): void {
    const group = this.get(groupId, userId);
    if (!group.members.some((m) => m.id === memberId)) throw AppError.notFound("Member");
    const used = this.db
      .prepare(
        `SELECT 1 FROM expenses WHERE paid_by = @memberId
         UNION SELECT 1 FROM expense_shares WHERE member_id = @memberId
         UNION SELECT 1 FROM payments WHERE from_member_id = @memberId OR to_member_id = @memberId
         LIMIT 1`,
      )
      .get({ memberId });
    if (used) {
      throw AppError.conflict("This member has expenses or payments, so they cannot be removed");
    }
    this.db.prepare("DELETE FROM members WHERE id = ?").run(memberId);
  }

  // ---- expenses -------------------------------------------------------

  listExpenses(groupId: number, userId: number): Expense[] {
    this.get(groupId, userId);
    return this.loadExpenses(groupId);
  }

  getExpense(groupId: number, userId: number, expenseId: number): Expense {
    this.get(groupId, userId);
    const expense = this.loadExpenses(groupId, expenseId)[0];
    if (!expense) throw AppError.notFound("Expense");
    return expense;
  }

  addExpense(groupId: number, userId: number, input: CreateExpenseInput): Expense {
    const group = this.get(groupId, userId);
    const memberIds = new Set(group.members.map((m) => m.id));
    if (!memberIds.has(input.paidBy)) {
      throw new SplitError(`Member ${input.paidBy} is not in this group`, "paidBy");
    }
    const shares = computeShares(input.amount, input.split);
    for (const share of shares) {
      if (!memberIds.has(share.memberId)) {
        throw new SplitError(`Member ${share.memberId} is not in this group`, "split");
      }
    }
    if (shares.every((s) => s.amount === 0)) {
      throw new SplitError("At least one share must be more than zero", "split");
    }

    const expenseId = this.db.transaction(() => {
      const row = this.db
        .prepare(
          `INSERT INTO expenses (group_id, description, amount, paid_by, split_type, spent_on, created_by)
           VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(
          groupId,
          input.description,
          input.amount,
          input.paidBy,
          input.split.type,
          input.date ?? today(),
          userId,
        ) as { id: number };
      const insertShare = this.db.prepare(
        "INSERT INTO expense_shares (expense_id, member_id, amount) VALUES (?, ?, ?)",
      );
      for (const share of shares) insertShare.run(row.id, share.memberId, share.amount);
      return row.id;
    })();
    return this.getExpense(groupId, userId, expenseId);
  }

  deleteExpense(groupId: number, userId: number, expenseId: number): void {
    this.getExpense(groupId, userId, expenseId);
    this.db.prepare("DELETE FROM expenses WHERE id = ?").run(expenseId);
  }

  /** Two queries for the whole list (no N+1): expenses, then all their shares. */
  private loadExpenses(groupId: number, expenseId?: number): Expense[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM expenses WHERE group_id = @groupId AND (@expenseId IS NULL OR id = @expenseId)
          ORDER BY spent_on DESC, id DESC`,
      )
      .all({ groupId, expenseId: expenseId ?? null }) as ExpenseRow[];
    const shares = this.db
      .prepare(
        `SELECT s.expense_id, s.member_id, s.amount FROM expense_shares s
           JOIN expenses e ON e.id = s.expense_id
          WHERE e.group_id = @groupId AND (@expenseId IS NULL OR e.id = @expenseId)
          ORDER BY s.member_id`,
      )
      .all({ groupId, expenseId: expenseId ?? null }) as {
      expense_id: number;
      member_id: number;
      amount: number;
    }[];

    const byExpense = new Map<number, { memberId: number; amount: number }[]>();
    for (const s of shares) {
      const list = byExpense.get(s.expense_id) ?? [];
      list.push({ memberId: s.member_id, amount: s.amount });
      byExpense.set(s.expense_id, list);
    }
    return rows.map((r) => ({
      id: r.id,
      description: r.description,
      amount: r.amount,
      paidBy: r.paid_by,
      splitType: r.split_type,
      date: r.spent_on,
      createdAt: r.created_at,
      shares: byExpense.get(r.id) ?? [],
    }));
  }

  // ---- payments -------------------------------------------------------

  listPayments(groupId: number, userId: number): Payment[] {
    this.get(groupId, userId);
    return this.loadPayments(groupId);
  }

  private loadPayments(groupId: number): Payment[] {
    return (
      this.db
        .prepare("SELECT * FROM payments WHERE group_id = ? ORDER BY paid_on DESC, id DESC")
        .all(groupId) as PaymentRow[]
    ).map(toPayment);
  }

  addPayment(groupId: number, userId: number, input: CreatePaymentInput): Payment {
    const group = this.get(groupId, userId);
    const memberIds = new Set(group.members.map((m) => m.id));
    for (const [path, id] of [
      ["from", input.from],
      ["to", input.to],
    ] as const) {
      if (!memberIds.has(id)) throw new SplitError(`Member ${id} is not in this group`, path);
    }
    const row = this.db
      .prepare(
        `INSERT INTO payments (group_id, from_member_id, to_member_id, amount, paid_on)
         VALUES (?, ?, ?, ?, ?) RETURNING *`,
      )
      .get(groupId, input.from, input.to, input.amount, input.date ?? today()) as PaymentRow;
    return toPayment(row);
  }

  // ---- balances and settle-up -----------------------------------------

  balances(groupId: number, userId: number) {
    const group = this.get(groupId, userId);
    const names = new Map(group.members.map((m) => [m.id, m.name]));
    const balances = computeBalances(
      group.members.map((m) => m.id),
      this.loadExpenses(groupId),
      this.loadPayments(groupId).map((p) => ({
        fromMemberId: p.from,
        toMemberId: p.to,
        amount: p.amount,
      })),
    );
    return {
      group,
      names,
      balances,
      response: {
        currency: group.currency,
        members: balances.map((b) => ({
          ...b,
          name: names.get(b.memberId),
          balanceFormatted: formatMinor(b.balance, group.currency),
        })),
      },
    };
  }

  settleUp(groupId: number, userId: number) {
    const { group, names, balances } = this.balances(groupId, userId);
    const transfers = settleUp(balances).map((t) => ({
      from: { memberId: t.from, name: names.get(t.from) },
      to: { memberId: t.to, name: names.get(t.to) },
      amount: t.amount,
      amountFormatted: formatMinor(t.amount, group.currency),
    }));
    return {
      currency: group.currency,
      transferCount: transfers.length,
      transfers,
    };
  }
}

function findDuplicate(names: string[]): string | undefined {
  const seen = new Set<string>();
  for (const name of names) {
    const key = name.toLowerCase();
    if (seen.has(key)) return name;
    seen.add(key);
  }
  return undefined;
}
