# expense-splitter-api

**A REST API that splits shared costs in a group and works out who pays whom, using the fewest transfers.**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node 20 | 22](https://img.shields.io/badge/node-20%20%7C%2022-339933)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178c6)
![Tests: 51](https://img.shields.io/badge/tests-51%20passing-brightgreen)

![Swagger UI at /docs: the settle-up endpoint run against the seed data returns three transfers that clear every balance](docs/demo.png)

_Swagger UI at `/docs`, signed in as the seed user. `GET /groups/1/settle-up` returns three transfers that clear the whole trip. All names and amounts are made up._

## Why

Four friends go away for a weekend. One pays for the cabin, one for food, one for petrol, two share a boat. At the end nobody knows who owes what. This API keeps the shared costs of a group and answers two questions:

- **Balances**: how much is each person up or down?
- **Settle up**: what is the shortest list of payments that makes everyone even?

It is small on purpose (about 1,400 lines of TypeScript plus the OpenAPI document), so every part can be explained.

## Features

- **Accounts**: register and log in with email and password (bcrypt hash), JWT bearer tokens.
- **Groups and members**: the creator is the first member; others can be just a name ("Dev, no app") or linked to an account by email so they can see the group.
- **Expenses with three split types**:
  - `equal` among chosen members,
  - `exact` amounts (must add up to the total),
  - `percentage` (must add up to 100%, up to 2 decimals).
- **Pennies are never lost**: money is stored as integers in minor units, and splits use the largest remainder method, so £10.00 three ways is £3.34 + £3.33 + £3.33.
- **Balances and settle-up** with the provably fewest transfers for groups up to 16 people (greedy above that).
- **Payments**: record that someone paid another member back; balances update.
- **Validation** with zod and **one error format** for everything: `{ "error": { "code", "message", "details"? } }`.
- **OpenAPI 3.1** spec at `/openapi.json` and **Swagger UI** at `/docs`.
- **Seed script** with a sample trip and a flat-share group.

## Tech stack

| Area       | Choice                                                         |
| ---------- | -------------------------------------------------------------- |
| Runtime    | Node.js 22, TypeScript (strict, `noUncheckedIndexedAccess`)    |
| Web        | Express 5 (async errors reach the error handler without glue)  |
| Data       | SQLite via `better-sqlite3` (synchronous, fast, transactions)  |
| Auth       | `jsonwebtoken` (HS256, pinned), `bcryptjs` (pure-JS bcrypt)    |
| Validation | zod 4                                                          |
| Docs       | Hand-written OpenAPI 3.1 + `swagger-ui-express`                |
| Tests      | Vitest + supertest, in-memory SQLite per test                  |
| Quality    | ESLint (typescript-eslint strict), Prettier, GitHub Actions CI |

## Architecture

```mermaid
flowchart LR
    C[Client / Swagger UI] -->|JSON + Bearer JWT| R[Express routes<br/>parse with zod]
    R --> A[requireAuth<br/>verify JWT]
    R --> S[Services<br/>UserService, GroupService]
    S --> D[Domain<br/>allocate, computeShares,<br/>computeBalances, settleUp]
    S --> DB[(SQLite<br/>users, groups, members,<br/>expenses, shares, payments)]
    R -. errors .-> E[Error handler<br/>one JSON shape]
```

The layers have one job each:

- **Routes** only parse input and send JSON.
- **Services** check access (a group you are not in is a 404) and run SQL inside transactions.
- **Domain** is pure functions with no database or HTTP, so the money rules are easy to unit test.

### How settle-up works

1. Each member's balance = what they paid − their shares + payments they sent − payments they received. Balances always add up to zero.
2. A group of _k_ people whose balances add up to zero can always be settled with _k − 1_ transfers.
3. So the fewest transfers = (people with a non-zero balance) − (the largest number of separate zero-sum groups they can be split into).
4. For up to 16 people the code finds that split exactly with a bitmask dynamic programme (2^n states), then settles each group with the greedy "biggest debtor pays biggest creditor" rule.
5. Above 16 people it uses greedy alone, which is never worse than _n − 1_ transfers.

Example where this matters: balances `+6, −3, +4, −3, −4`. Greedy needs 4 transfers; the exact search sees `{+4, −4}` and `{+6, −3, −3}` and needs 3. This case is a unit test.

## Project structure

```
src/
  app.ts            createApp(): middleware, routes, docs, error handler
  server.ts         starts the HTTP server
  config.ts         env settings (refuses a weak JWT secret in production)
  routes.ts         thin Express routers for /auth and /groups
  openapi.ts        OpenAPI 3.1 document
  auth/auth.ts      bcrypt, JWT sign/verify, requireAuth middleware
  http/errors.ts    AppError and the error handler
  http/schemas.ts   zod schemas for every request body
  services/         UserService, GroupService (SQL + access checks)
  domain/           money.ts (allocate), splits.ts, settle.ts
  db/               database.ts (schema), seed.ts, seed-cli.ts
test/               Vitest + supertest suites
```

## How to run

Requires Node 20.19+ or 22.

```bash
npm install
cp .env.example .env      # optional; sensible dev defaults are built in
npm run seed              # creates data/expenses.db with sample data
npm run dev               # http://localhost:3000/docs
```

Sign in with `ava@example.test` / `password123` (`POST /auth/login`), press **Authorize** in Swagger UI and paste the token. Try `GET /groups/1/settle-up`.

Production build:

```bash
npm run build
NODE_ENV=production JWT_SECRET=<32+ random chars> npm start
```

### Example

```bash
curl -X POST localhost:3000/groups/1/expenses \
  -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"description":"Dinner","amount":1000,"paidBy":1,
       "split":{"type":"equal","memberIds":[1,2,3]}}'
# shares: 334, 333, 333
```

## Tests

```bash
npm test          # 51 tests
npm run lint      # ESLint + Prettier
npm run typecheck
```

| Suite                | What it checks                                                                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `money.test.ts`      | Largest remainder rounding, splits always add up, exact / percentage rules, duplicates                                                          |
| `settle.test.ts`     | Balances, minimal transfers, a case where greedy loses, 200 random groups (always settles, never more than n − 1), large-group fallback         |
| `auth.test.ts`       | Register / login, bcrypt hash stored, same error for wrong password and unknown email, expired, forged and `alg: none` tokens rejected          |
| `validation.test.ts` | Field-level error details, invalid JSON, fractional pennies, unknown split type, unknown routes                                                 |
| `routes.test.ts`     | Groups, members, expenses, balances, settle-up, payments, 404 for other people's groups, every OpenAPI path is a real route, seed data balances |

Each test gets its own in-memory SQLite database, so tests never share state.

## What I would add next

- Refresh tokens and logout (token deny-list), plus rate limiting on `/auth/login`.
- Multiple currencies in one group with stored exchange rates.
- Editing an expense (today: delete and add again), with an audit history.
- Pagination on the expense list.
- Generate the OpenAPI document from the zod schemas so they can never differ.
- Postgres behind the same service interface for multi-instance deployment.

## Licence

MIT © 2026 Hira Tanveer
