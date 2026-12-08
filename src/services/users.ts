import type { Db } from "../db/database.js";
import { hashPassword, verifyPassword } from "../auth/auth.js";
import { AppError } from "../http/errors.js";
import type { RegisterInput } from "../http/schemas.js";

export interface User {
  id: number;
  email: string;
  name: string;
  createdAt: string;
}

interface UserRow {
  id: number;
  email: string;
  name: string;
  password_hash: string;
  created_at: string;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  name: row.name,
  createdAt: row.created_at,
});

export class UserService {
  // Comparing against this when the email is unknown makes "no such user"
  // take as long as "wrong password", so timing does not reveal accounts.
  private dummyHash: Promise<string> | undefined;

  constructor(
    private readonly db: Db,
    private readonly bcryptRounds: number,
  ) {}

  async register(input: RegisterInput): Promise<User> {
    const exists = this.db.prepare("SELECT 1 FROM users WHERE email = ?").get(input.email);
    if (exists) throw AppError.conflict("An account with this email already exists");

    const hash = await hashPassword(input.password, this.bcryptRounds);
    const row = this.db
      .prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?) RETURNING *")
      .get(input.email.toLowerCase(), input.name, hash) as UserRow;
    return toUser(row);
  }

  async login(email: string, password: string): Promise<User> {
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
      UserRow | undefined;
    this.dummyHash ??= hashPassword("not-a-real-password", this.bcryptRounds);
    const ok = await verifyPassword(password, row?.password_hash ?? (await this.dummyHash));
    if (!row || !ok) {
      // Same answer for unknown email and wrong password: no account enumeration.
      throw new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect");
    }
    return toUser(row);
  }

  get(id: number): User {
    const row = this.db.prepare("SELECT * FROM users WHERE id = ?").get(id) as UserRow | undefined;
    if (!row) throw AppError.unauthorized("This account no longer exists");
    return toUser(row);
  }

  findByEmail(email: string): User | undefined {
    const row = this.db.prepare("SELECT * FROM users WHERE email = ?").get(email) as
      UserRow | undefined;
    return row ? toUser(row) : undefined;
  }
}
