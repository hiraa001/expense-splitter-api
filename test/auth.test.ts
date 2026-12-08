import jwt from "jsonwebtoken";
import { describe, expect, it } from "vitest";
import { makeApp, registerUser, TEST_SECRET } from "./helpers.js";

describe("auth", () => {
  it("registers, then logs in with the same password", async () => {
    const { app, api } = makeApp();
    const { user } = await registerUser(app);
    expect(user).toMatchObject({ name: "Ava", email: "ava@example.test" });
    expect(user).not.toHaveProperty("passwordHash");

    const res = await api()
      .post("/auth/login")
      .send({ email: "AVA@example.test", password: "password123" })
      .expect(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user.id).toBe(user.id);
  });

  it("stores a bcrypt hash, never the password", async () => {
    const { app, db } = makeApp();
    await registerUser(app);
    const row = db.prepare("SELECT password_hash FROM users").get() as {
      password_hash: string;
    };
    expect(row.password_hash).toMatch(/^\$2[aby]\$04\$/);
    expect(row.password_hash).not.toContain("password123");
  });

  it("refuses a second account with the same email (any case)", async () => {
    const { app, api } = makeApp();
    await registerUser(app);
    const res = await api()
      .post("/auth/register")
      .send({
        email: "Ava@Example.test",
        name: "Other",
        password: "password123",
      })
      .expect(409);
    expect(res.body.error.code).toBe("CONFLICT");
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const { app, api } = makeApp();
    await registerUser(app);
    const wrong = await api()
      .post("/auth/login")
      .send({ email: "ava@example.test", password: "nope-nope" })
      .expect(401);
    const unknown = await api()
      .post("/auth/login")
      .send({ email: "zed@example.test", password: "nope-nope" })
      .expect(401);
    expect(wrong.body).toEqual(unknown.body);
    expect(wrong.body.error.code).toBe("INVALID_CREDENTIALS");
  });

  it("/auth/me needs a valid bearer token", async () => {
    const { app, api } = makeApp();
    const { token } = await registerUser(app);
    await api().get("/auth/me").expect(401);
    await api().get("/auth/me").set("Authorization", "Bearer not-a-token").expect(401);
    await api().get("/auth/me").set("Authorization", `Basic ${token}`).expect(401);
    const res = await api().get("/auth/me").set("Authorization", `Bearer ${token}`).expect(200);
    expect(res.body.user.name).toBe("Ava");
  });

  it("rejects expired tokens and tokens signed with another secret", async () => {
    const { app, api } = makeApp();
    const { user } = await registerUser(app);
    const expired = jwt.sign({ email: "ava@example.test" }, TEST_SECRET, {
      subject: String(user.id),
      expiresIn: -10,
    });
    const forged = jwt.sign({ email: "ava@example.test" }, "someone-elses-secret", {
      subject: String(user.id),
    });
    for (const token of [expired, forged]) {
      const res = await api().get("/auth/me").set("Authorization", `Bearer ${token}`).expect(401);
      expect(res.body.error.code).toBe("UNAUTHORIZED");
    }
  });

  it("rejects an unsigned (alg: none) token", async () => {
    const { app, api } = makeApp();
    const { user } = await registerUser(app);
    const none = jwt.sign({ email: "ava@example.test" }, "", {
      subject: String(user.id),
      algorithm: "none",
    });
    await api().get("/auth/me").set("Authorization", `Bearer ${none}`).expect(401);
  });
});
