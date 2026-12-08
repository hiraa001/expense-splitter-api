import { loadConfig } from "../config.js";
import { openDatabase } from "./database.js";
import { SEED_PASSWORD, seed } from "./seed.js";

const config = loadConfig();
const db = openDatabase(config.databasePath);
db.exec(
  "DELETE FROM payments; DELETE FROM expenses; DELETE FROM members; DELETE FROM groups; DELETE FROM users;",
);
const result = await seed(db, config.bcryptRounds);
console.log(
  `Seeded ${config.databasePath}: sign in as ava@example.test or ben@example.test, password "${SEED_PASSWORD}". Group ids: ${result.groups.join(", ")}`,
);
db.close();
