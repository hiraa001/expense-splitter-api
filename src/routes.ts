import { Router } from "express";
import { currentUser, requireAuth, signToken, type AuthConfig } from "./auth/auth.js";
import {
  addMemberSchema,
  createExpenseSchema,
  createGroupSchema,
  createPaymentSchema,
  idParam,
  loginSchema,
  registerSchema,
} from "./http/schemas.js";
import type { GroupService } from "./services/groups.js";
import type { UserService } from "./services/users.js";

/** Routes stay thin: parse input with zod, call a service, send JSON. */
export function authRoutes(users: UserService, config: AuthConfig): Router {
  const router = Router();

  router.post("/register", async (req, res) => {
    const input = registerSchema.parse(req.body);
    const user = await users.register(input);
    res.status(201).json({ user, token: signToken(user, config) });
  });

  router.post("/login", async (req, res) => {
    const input = loginSchema.parse(req.body);
    const user = await users.login(input.email, input.password);
    res.json({ user, token: signToken(user, config) });
  });

  router.get("/me", requireAuth(config), (req, res) => {
    res.json({ user: users.get(currentUser(req).id) });
  });

  return router;
}

export function groupRoutes(groups: GroupService, config: AuthConfig): Router {
  const router = Router();
  router.use(requireAuth(config));

  const gid = (params: Record<string, string | undefined>) => idParam.parse(params["groupId"]);
  const uid = (req: Parameters<typeof currentUser>[0]) => currentUser(req).id;

  router.get("/", (req, res) => {
    res.json({ groups: groups.listForUser(uid(req)) });
  });

  router.post("/", (req, res) => {
    const group = groups.create(uid(req), createGroupSchema.parse(req.body));
    res.status(201).location(`/groups/${group.id}`).json(group);
  });

  router.get("/:groupId", (req, res) => {
    res.json(groups.get(gid(req.params), uid(req)));
  });

  router.delete("/:groupId", (req, res) => {
    groups.delete(gid(req.params), uid(req));
    res.status(204).end();
  });

  router.post("/:groupId/members", (req, res) => {
    const member = groups.addMember(gid(req.params), uid(req), addMemberSchema.parse(req.body));
    res.status(201).json(member);
  });

  router.delete("/:groupId/members/:memberId", (req, res) => {
    groups.removeMember(gid(req.params), uid(req), idParam.parse(req.params.memberId));
    res.status(204).end();
  });

  router.get("/:groupId/expenses", (req, res) => {
    res.json({ expenses: groups.listExpenses(gid(req.params), uid(req)) });
  });

  router.post("/:groupId/expenses", (req, res) => {
    const expense = groups.addExpense(
      gid(req.params),
      uid(req),
      createExpenseSchema.parse(req.body),
    );
    res.status(201).json(expense);
  });

  router.get("/:groupId/expenses/:expenseId", (req, res) => {
    res.json(groups.getExpense(gid(req.params), uid(req), idParam.parse(req.params.expenseId)));
  });

  router.delete("/:groupId/expenses/:expenseId", (req, res) => {
    groups.deleteExpense(gid(req.params), uid(req), idParam.parse(req.params.expenseId));
    res.status(204).end();
  });

  router.get("/:groupId/payments", (req, res) => {
    res.json({ payments: groups.listPayments(gid(req.params), uid(req)) });
  });

  router.post("/:groupId/payments", (req, res) => {
    const payment = groups.addPayment(
      gid(req.params),
      uid(req),
      createPaymentSchema.parse(req.body),
    );
    res.status(201).json(payment);
  });

  router.get("/:groupId/balances", (req, res) => {
    res.json(groups.balances(gid(req.params), uid(req)).response);
  });

  router.get("/:groupId/settle-up", (req, res) => {
    res.json(groups.settleUp(gid(req.params), uid(req)));
  });

  return router;
}
