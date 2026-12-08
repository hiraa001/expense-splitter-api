import type { Test } from "supertest";
import { describe, expect, it } from "vitest";
import { openApiSpec } from "../src/openapi.js";
import { seed } from "../src/db/seed.js";
import { makeApp, registerUser } from "./helpers.js";

async function tripGroup() {
  const ctx = makeApp();
  const { token, user } = await registerUser(ctx.app);
  const auth = { Authorization: `Bearer ${token}` };
  const res = await ctx
    .api()
    .post("/groups")
    .set(auth)
    .send({ name: "Weekend away", members: ["Ben", "Chloe"] })
    .expect(201);
  const [ava, ben, chloe] = res.body.members.map((m: { id: number }) => m.id) as number[];
  return {
    ...ctx,
    auth,
    user,
    groupId: res.body.id as number,
    ava: ava!,
    ben: ben!,
    chloe: chloe!,
  };
}

describe("groups", () => {
  it("creates a group with the creator as the first linked member", async () => {
    const { api, auth, user, groupId } = await tripGroup();
    const res = await api().get(`/groups/${groupId}`).set(auth).expect(200);
    expect(res.body.name).toBe("Weekend away");
    expect(res.body.currency).toBe("GBP");
    expect(res.body.members).toEqual([
      expect.objectContaining({ name: "Ava", userId: user.id }),
      expect.objectContaining({ name: "Ben", userId: null }),
      expect.objectContaining({ name: "Chloe", userId: null }),
    ]);
    const list = await api().get("/groups").set(auth).expect(200);
    expect(list.body.groups).toEqual([expect.objectContaining({ id: groupId, memberCount: 3 })]);
  });

  it("hides other people's groups behind a 404", async () => {
    const { app, api, groupId } = await tripGroup();
    const stranger = await registerUser(app, "Zed");
    const res = await api()
      .get(`/groups/${groupId}`)
      .set("Authorization", `Bearer ${stranger.token}`)
      .expect(404);
    expect(res.body.error.code).toBe("NOT_FOUND");
    await api()
      .get(`/groups/${groupId}/balances`)
      .set("Authorization", `Bearer ${stranger.token}`)
      .expect(404);
  });

  it("links a member to an account by email, so they can see the group", async () => {
    const { app, api, auth, groupId } = await tripGroup();
    const dev = await registerUser(app, "Dev");
    await api()
      .post(`/groups/${groupId}/members`)
      .set(auth)
      .send({ name: "Dev", email: "dev@example.test" })
      .expect(201);
    await api().get(`/groups/${groupId}`).set("Authorization", `Bearer ${dev.token}`).expect(200);
    // and only the creator may delete it
    await api()
      .delete(`/groups/${groupId}`)
      .set("Authorization", `Bearer ${dev.token}`)
      .expect(403);
  });

  it("refuses duplicate member names", async () => {
    const { api, auth, groupId } = await tripGroup();
    const res = await api()
      .post(`/groups/${groupId}/members`)
      .set(auth)
      .send({ name: "ben" })
      .expect(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("removes an unused member but keeps one with expenses", async () => {
    const { api, auth, groupId, ava, ben, chloe } = await tripGroup();
    await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "Taxi",
        amount: 2000,
        paidBy: ava,
        split: { type: "equal", memberIds: [ava, ben] },
      })
      .expect(201);
    await api().delete(`/groups/${groupId}/members/${ben}`).set(auth).expect(409);
    await api().delete(`/groups/${groupId}/members/${chloe}`).set(auth).expect(204);
  });

  it("deletes a group and everything in it", async () => {
    const { api, auth, groupId, ava } = await tripGroup();
    await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "Taxi",
        amount: 2000,
        paidBy: ava,
        split: { type: "equal", memberIds: [ava] },
      });
    await api().delete(`/groups/${groupId}`).set(auth).expect(204);
    await api().get(`/groups/${groupId}`).set(auth).expect(404);
  });
});

describe("expenses, balances and settle-up", () => {
  it("stores the shares of an equal split down to the penny", async () => {
    const { api, auth, groupId, ava, ben, chloe } = await tripGroup();
    const res = await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "Dinner",
        amount: 1000,
        paidBy: ava,
        date: "2026-12-05",
        split: { type: "equal", memberIds: [ava, ben, chloe] },
      })
      .expect(201);
    expect(res.body).toMatchObject({
      description: "Dinner",
      amount: 1000,
      splitType: "equal",
      date: "2026-12-05",
    });
    expect(res.body.shares.map((s: { amount: number }) => s.amount)).toEqual([334, 333, 333]);

    const one = await api().get(`/groups/${groupId}/expenses/${res.body.id}`).set(auth).expect(200);
    expect(one.body).toEqual(res.body);
  });

  it("answers a split that does not add up with 422 INVALID_SPLIT", async () => {
    const { api, auth, groupId, ava, ben } = await tripGroup();
    const res = await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "Tickets",
        amount: 5000,
        paidBy: ava,
        split: {
          type: "percentage",
          shares: [
            { memberId: ava, percent: 50 },
            { memberId: ben, percent: 40 },
          ],
        },
      })
      .expect(422);
    expect(res.body.error).toMatchObject({
      code: "INVALID_SPLIT",
      message: "Percentages add up to 90.00%, not 100%",
    });
  });

  it("refuses members from another group", async () => {
    const { api, auth, groupId, ava } = await tripGroup();
    const other = await api().post("/groups").set(auth).send({ name: "Other" });
    const outsider = other.body.members[0].id;
    await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "X",
        amount: 100,
        paidBy: outsider,
        split: { type: "equal", memberIds: [ava] },
      })
      .expect(422);
    await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "X",
        amount: 100,
        paidBy: ava,
        split: { type: "equal", memberIds: [outsider] },
      })
      .expect(422);
  });

  it("computes balances and the fewest transfers, then a payment clears a debt", async () => {
    const { api, auth, groupId, ava, ben, chloe } = await tripGroup();
    const add = (body: object) =>
      api().post(`/groups/${groupId}/expenses`).set(auth).send(body).expect(201);
    await add({
      description: "Cabin",
      amount: 30000,
      paidBy: ava,
      split: { type: "equal", memberIds: [ava, ben, chloe] },
    });
    await add({
      description: "Food",
      amount: 6000,
      paidBy: ben,
      split: {
        type: "exact",
        shares: [
          { memberId: ava, amount: 1000 },
          { memberId: ben, amount: 2000 },
          { memberId: chloe, amount: 3000 },
        ],
      },
    });

    const balances = await api().get(`/groups/${groupId}/balances`).set(auth).expect(200);
    const byName = Object.fromEntries(
      balances.body.members.map((m: { name: string; balance: number }) => [m.name, m.balance]),
    );
    // Ava: paid 300.00, owes 100 + 10 -> +190.00; Ben: paid 60, owes 100 + 20 -> -60.00; Chloe -130.00
    expect(byName).toEqual({ Ava: 19000, Ben: -6000, Chloe: -13000 });
    expect(balances.body.members[0].balanceFormatted).toBe("£190.00");

    const settle = await api().get(`/groups/${groupId}/settle-up`).set(auth).expect(200);
    expect(settle.body.transferCount).toBe(2);
    expect(settle.body.transfers).toEqual([
      {
        from: { memberId: chloe, name: "Chloe" },
        to: { memberId: ava, name: "Ava" },
        amount: 13000,
        amountFormatted: "£130.00",
      },
      {
        from: { memberId: ben, name: "Ben" },
        to: { memberId: ava, name: "Ava" },
        amount: 6000,
        amountFormatted: "£60.00",
      },
    ]);

    await api()
      .post(`/groups/${groupId}/payments`)
      .set(auth)
      .send({ from: chloe, to: ava, amount: 13000 })
      .expect(201);
    const after = await api().get(`/groups/${groupId}/settle-up`).set(auth).expect(200);
    expect(after.body.transfers).toEqual([expect.objectContaining({ amount: 6000 })]);
    const payments = await api().get(`/groups/${groupId}/payments`).set(auth).expect(200);
    expect(payments.body.payments).toHaveLength(1);
  });

  it("deleting an expense takes it out of the balances", async () => {
    const { api, auth, groupId, ava, ben } = await tripGroup();
    const e = await api()
      .post(`/groups/${groupId}/expenses`)
      .set(auth)
      .send({
        description: "Taxi",
        amount: 2000,
        paidBy: ava,
        split: { type: "equal", memberIds: [ava, ben] },
      });
    await api().delete(`/groups/${groupId}/expenses/${e.body.id}`).set(auth).expect(204);
    const settle = await api().get(`/groups/${groupId}/settle-up`).set(auth).expect(200);
    expect(settle.body.transfers).toEqual([]);
    await api().get(`/groups/${groupId}/expenses/${e.body.id}`).set(auth).expect(404);
  });

  it("refuses a payment to yourself", async () => {
    const { api, auth, groupId, ava } = await tripGroup();
    await api()
      .post(`/groups/${groupId}/payments`)
      .set(auth)
      .send({ from: ava, to: ava, amount: 100 })
      .expect(400);
  });
});

describe("docs and seed", () => {
  it("serves the OpenAPI spec and Swagger UI", async () => {
    const { api } = makeApp();
    const spec = await api().get("/openapi.json").expect(200);
    expect(spec.body.openapi).toMatch(/^3\./);
    const docs = await api().get("/docs/").expect(200);
    expect(docs.text).toContain("swagger-ui");
  });

  it("every path in the spec is a real route (no 'No route' 404s)", async () => {
    const { app, api } = makeApp();
    const { token } = await registerUser(app);
    for (const [path, ops] of Object.entries(openApiSpec.paths)) {
      const url = path.replace(/\{[^}]+\}/g, "999");
      for (const method of Object.keys(ops).filter((k) => k !== "parameters")) {
        const res = await (api() as unknown as Record<string, (u: string) => Test>)[method]!(url)
          .set("Authorization", `Bearer ${token}`)
          .send({});
        expect(res.body?.error?.message ?? "", `${method} ${path}`).not.toMatch(/^No route/);
      }
    }
  });

  it("the seed data balances to zero and settles", async () => {
    const { db, api } = makeApp();
    await seed(db, 4);
    const login = await api()
      .post("/auth/login")
      .send({ email: "ava@example.test", password: "password123" })
      .expect(200);
    const auth = { Authorization: `Bearer ${login.body.token}` };
    const groups = await api().get("/groups").set(auth).expect(200);
    const trip = groups.body.groups.find((g: { name: string }) => g.name === "Lake District trip");
    const balances = await api().get(`/groups/${trip.id}/balances`).set(auth).expect(200);
    const total = balances.body.members.reduce(
      (s: number, m: { balance: number }) => s + m.balance,
      0,
    );
    expect(total).toBe(0);
    const settle = await api().get(`/groups/${trip.id}/settle-up`).set(auth).expect(200);
    expect(settle.body.transferCount).toBeGreaterThan(0);
    expect(settle.body.transferCount).toBeLessThanOrEqual(3);
  });
});
