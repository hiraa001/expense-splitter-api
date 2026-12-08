/**
 * Fills the database with a small, made-up example so the API has something to show.
 * Run it with `npm run seed` (see seed-cli.ts).
 * Every person and amount here is synthetic.
 */
import { GroupService } from "../services/groups.js";
import { UserService } from "../services/users.js";
import type { Db } from "./database.js";

export const SEED_PASSWORD = "password123";

export async function seed(db: Db, bcryptRounds = 10) {
  const users = new UserService(db, bcryptRounds);
  const groups = new GroupService(db, users);

  const ava = await users.register({
    email: "ava@example.test",
    name: "Ava",
    password: SEED_PASSWORD,
  });
  const ben = await users.register({
    email: "ben@example.test",
    name: "Ben",
    password: SEED_PASSWORD,
  });

  const trip = groups.create(ava.id, {
    name: "Lake District trip",
    currency: "GBP",
    members: ["Chloe", "Dev"],
  });
  const [a, c, d] = trip.members.map((m) => m.id) as [number, number, number];
  const b = groups.addMember(trip.id, ava.id, {
    name: "Ben",
    email: ben.email,
  }).id;
  const everyone = [a, b, c, d];

  groups.addExpense(trip.id, ava.id, {
    description: "Cabin, 2 nights",
    amount: 36_000,
    paidBy: a,
    date: "2026-11-27",
    split: { type: "equal", memberIds: everyone },
  });
  groups.addExpense(trip.id, ava.id, {
    description: "Food shop",
    amount: 8_437,
    paidBy: b,
    date: "2026-11-27",
    split: { type: "equal", memberIds: everyone },
  });
  groups.addExpense(trip.id, ava.id, {
    description: "Petrol",
    amount: 6_000,
    paidBy: c,
    date: "2026-11-28",
    split: {
      type: "percentage",
      shares: [
        { memberId: a, percent: 25 },
        { memberId: b, percent: 25 },
        { memberId: c, percent: 25 },
        { memberId: d, percent: 25 },
      ],
    },
  });
  groups.addExpense(trip.id, ava.id, {
    description: "Boat hire (Ben and Dev only)",
    amount: 4_500,
    paidBy: d,
    date: "2026-11-28",
    split: {
      type: "exact",
      shares: [
        { memberId: b, amount: 2_250 },
        { memberId: d, amount: 2_250 },
      ],
    },
  });
  groups.addPayment(trip.id, ava.id, {
    from: d,
    to: a,
    amount: 5_000,
    date: "2026-11-30",
  });

  const flat = groups.create(ben.id, {
    name: "Flat 4B bills",
    currency: "GBP",
    members: ["Eli"],
  });
  const [fb, fe] = flat.members.map((m) => m.id) as [number, number];
  groups.addExpense(flat.id, ben.id, {
    description: "Broadband (December)",
    amount: 3_299,
    paidBy: fb,
    date: "2026-12-01",
    split: { type: "equal", memberIds: [fb, fe] },
  });

  return { users: [ava, ben], groups: [trip.id, flat.id] };
}
