import express from "express";
import swaggerUi from "swagger-ui-express";
import type { AuthConfig } from "./auth/auth.js";
import type { Db } from "./db/database.js";
import { errorHandler, notFoundRoute } from "./http/errors.js";
import { openApiSpec } from "./openapi.js";
import { authRoutes, groupRoutes } from "./routes.js";
import { GroupService } from "./services/groups.js";
import { UserService } from "./services/users.js";

export interface AppOptions extends AuthConfig {
  db: Db;
  log?: (message: string) => void;
}

/** Builds the Express app. Tests call this with an in-memory database. */
export function createApp(options: AppOptions): express.Express {
  const users = new UserService(options.db, options.bcryptRounds);
  const groups = new GroupService(options.db, users);

  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });
  app.get("/openapi.json", (_req, res) => {
    res.json(openApiSpec);
  });
  app.use(
    "/docs",
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      customSiteTitle: "Expense Splitter API",
      customCss: ".swagger-ui .topbar { display: none }",
      swaggerOptions: { persistAuthorization: true, docExpansion: "list" },
    }),
  );
  app.get("/", (_req, res) => {
    res.redirect("/docs");
  });

  app.use("/auth", authRoutes(users, options));
  app.use("/groups", groupRoutes(groups, options));

  app.use(notFoundRoute);
  app.use(errorHandler(options.log));
  return app;
}
