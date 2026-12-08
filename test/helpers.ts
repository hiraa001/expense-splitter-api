import request from "supertest";
import { createApp } from "../src/app.js";
import { openDatabase } from "../src/db/database.js";

export const TEST_SECRET = "test-secret-that-is-long-enough-for-hs256";

/** A fresh app on an in-memory database, with fast bcrypt. */
export function makeApp() {
  const db = openDatabase(":memory:");
  const app = createApp({
    db,
    jwtSecret: TEST_SECRET,
    jwtExpiresIn: "1h",
    bcryptRounds: 4,
    log: () => {},
  });
  return { app, db, api: () => request(app) };
}

export async function registerUser(
  app: Parameters<typeof request>[0],
  name = "Ava",
  email = `${name.toLowerCase()}@example.test`,
) {
  const res = await request(app)
    .post("/auth/register")
    .send({ email, name, password: "password123" })
    .expect(201);
  return {
    token: res.body.token as string,
    user: res.body.user as { id: number; name: string },
  };
}
