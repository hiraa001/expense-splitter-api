import { describe, expect, it } from "vitest";
import { makeApp, registerUser } from "./helpers.js";

describe("validation and the error format", () => {
  it("lists every invalid field with its path", async () => {
    const { api } = makeApp();
    const res = await api()
      .post("/auth/register")
      .send({ email: "not-an-email", name: "", password: "short" })
      .expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    const paths = res.body.error.details.map((d: { path: string }) => d.path).sort();
    expect(paths).toEqual(["email", "name", "password"]);
  });

  it("answers malformed JSON with INVALID_JSON, not a stack trace", async () => {
    const { api } = makeApp();
    const res = await api()
      .post("/auth/login")
      .set("Content-Type", "application/json")
      .send('{"email": ')
      .expect(400);
    expect(res.body).toEqual({
      error: {
        code: "INVALID_JSON",
        message: "The request body is not valid JSON",
      },
    });
  });

  it("refuses amounts with fractions of a penny or below zero", async () => {
    const { app, api } = makeApp();
    const { token } = await registerUser(app);
    const group = await api()
      .post("/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Flat" })
      .expect(201);
    const me = group.body.members[0].id;

    for (const amount of [12.5, -100, 0, "1000"]) {
      const res = await api()
        .post(`/groups/${group.body.id}/expenses`)
        .set("Authorization", `Bearer ${token}`)
        .send({
          description: "Milk",
          amount,
          paidBy: me,
          split: { type: "equal", memberIds: [me] },
        })
        .expect(400);
      expect(res.body.error.details[0].path).toBe("amount");
    }
  });

  it("refuses an unknown split type", async () => {
    const { app, api } = makeApp();
    const { token } = await registerUser(app);
    const group = await api()
      .post("/groups")
      .set("Authorization", `Bearer ${token}`)
      .send({ name: "Flat" });
    const res = await api()
      .post(`/groups/${group.body.id}/expenses`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        description: "Milk",
        amount: 100,
        paidBy: 1,
        split: { type: "shares" },
      })
      .expect(400);
    expect(res.body.error.details[0].path).toBe("split.type");
  });

  it("refuses a bad currency code and non-numeric ids", async () => {
    const { app, api } = makeApp();
    const { token } = await registerUser(app);
    const auth = { Authorization: `Bearer ${token}` };
    await api().post("/groups").set(auth).send({ name: "Trip", currency: "pounds" }).expect(400);
    await api().get("/groups/abc").set(auth).expect(400);
  });

  it("answers unknown routes in the same error format", async () => {
    const { api } = makeApp();
    const res = await api().get("/nope").expect(404);
    expect(res.body.error).toEqual({
      code: "NOT_FOUND",
      message: "No route for GET /nope",
    });
  });
});
