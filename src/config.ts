export interface Config {
  port: number;
  databasePath: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  bcryptRounds: number;
}

const DEV_SECRET = "dev-only-secret-change-me";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const production = env["NODE_ENV"] === "production";
  const jwtSecret = env["JWT_SECRET"] ?? (production ? "" : DEV_SECRET);
  if (production && jwtSecret.length < 32) {
    throw new Error("Set JWT_SECRET to at least 32 random characters in production");
  }
  return {
    port: Number(env["PORT"] ?? 3000),
    databasePath: env["DATABASE_PATH"] ?? "data/expenses.db",
    jwtSecret,
    jwtExpiresIn: env["JWT_EXPIRES_IN"] ?? "1h",
    bcryptRounds: Number(env["BCRYPT_ROUNDS"] ?? 10),
  };
}
