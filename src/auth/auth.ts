import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { RequestHandler } from "express";
import { AppError } from "../http/errors.js";

export interface AuthConfig {
  jwtSecret: string;
  /** e.g. "1h". Short-lived on purpose: there is no refresh token in this small API. */
  jwtExpiresIn: string;
  /** bcrypt cost factor. 10 in production, 4 in tests to keep them fast. */
  bcryptRounds: number;
}

export interface AuthUser {
  id: number;
  email: string;
}

declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

export function hashPassword(password: string, rounds: number): Promise<string> {
  return bcrypt.hash(password, rounds);
}

export function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signToken(user: AuthUser, config: AuthConfig): string {
  return jwt.sign({ email: user.email }, config.jwtSecret, {
    subject: String(user.id),
    expiresIn: config.jwtExpiresIn as jwt.SignOptions["expiresIn"],
    algorithm: "HS256",
  });
}

export function verifyToken(token: string, config: AuthConfig): AuthUser {
  // Pinning the algorithm stops "alg: none" and algorithm-swap tricks.
  const payload = jwt.verify(token, config.jwtSecret, {
    algorithms: ["HS256"],
  });
  if (typeof payload === "string" || !payload.sub) throw new Error("Malformed token");
  return { id: Number(payload.sub), email: String(payload["email"]) };
}

/** Reads "Authorization: Bearer <token>" and puts the user on req.user. */
export function requireAuth(config: AuthConfig): RequestHandler {
  return (req, _res, next) => {
    const header = req.headers.authorization ?? "";
    const [scheme, token] = header.split(" ");
    if (scheme !== "Bearer" || !token) {
      next(AppError.unauthorized());
      return;
    }
    try {
      req.user = verifyToken(token, config);
      next();
    } catch {
      next(AppError.unauthorized("Your session is not valid or has expired. Sign in again."));
    }
  };
}

/** Use only after requireAuth. */
export function currentUser(req: { user?: AuthUser }): AuthUser {
  if (!req.user) throw AppError.unauthorized();
  return req.user;
}
