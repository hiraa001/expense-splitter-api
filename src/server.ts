import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { openDatabase } from "./db/database.js";

const config = loadConfig();
const db = openDatabase(config.databasePath);
const app = createApp({ db, ...config });

const server = app.listen(config.port, () => {
  console.log(`Expense Splitter API on http://localhost:${config.port}  (docs: /docs)`);
});

function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
