/**
 * OpenAPI 3.1 description of the API, served at /openapi.json and shown in Swagger UI at /docs.
 * A test checks that every path here is a real route, so the two cannot drift apart silently.
 */
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: object) => ({ "application/json": { schema } });
const errorResponse = (description: string) => ({
  description,
  content: json(ref("Error")),
});

const groupId = {
  name: "groupId",
  in: "path",
  required: true,
  schema: { type: "integer", minimum: 1 },
};
const expenseId = { ...groupId, name: "expenseId" };
const memberId = { ...groupId, name: "memberId" };

const common = {
  "400": errorResponse("Validation error"),
  "401": errorResponse("Missing or invalid token"),
  "404": errorResponse("Group not found (or you are not in it)"),
};

export const openApiSpec = {
  openapi: "3.1.0",
  info: {
    title: "Expense Splitter API",
    version: "1.0.0",
    description:
      "Split shared costs in a group and settle up with the fewest transfers.\n\n" +
      "**Money is in minor units**: `1250` means 12.50. Sign up with `POST /auth/register`, " +
      "then press **Authorize** and paste the token.\n\n" +
      "Every error has the same shape: `{ error: { code, message, details? } }`.",
    license: { name: "MIT" },
  },
  servers: [{ url: "/" }],
  tags: [
    { name: "Auth", description: "Accounts and tokens" },
    { name: "Groups", description: "Groups and their members" },
    { name: "Expenses", description: "Shared costs and how they are split" },
    {
      name: "Settle up",
      description: "Balances, who pays whom, and recorded payments",
    },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Error: {
        type: "object",
        required: ["error"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: {
                type: "string",
                enum: [
                  "VALIDATION_ERROR",
                  "INVALID_JSON",
                  "INVALID_SPLIT",
                  "UNAUTHORIZED",
                  "INVALID_CREDENTIALS",
                  "FORBIDDEN",
                  "NOT_FOUND",
                  "CONFLICT",
                  "INTERNAL_ERROR",
                ],
              },
              message: { type: "string" },
              details: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    path: { type: "string" },
                    message: { type: "string" },
                  },
                },
              },
            },
          },
        },
        example: {
          error: {
            code: "INVALID_SPLIT",
            message: "Percentages add up to 90.00%, not 100%",
            details: [
              {
                path: "split.shares",
                message: "Percentages add up to 90.00%, not 100%",
              },
            ],
          },
        },
      },
      User: {
        type: "object",
        properties: {
          id: { type: "integer" },
          email: { type: "string", format: "email" },
          name: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      AuthResult: {
        type: "object",
        properties: { user: ref("User"), token: { type: "string" } },
      },
      Member: {
        type: "object",
        properties: {
          id: { type: "integer" },
          name: { type: "string" },
          userId: { type: ["integer", "null"] },
        },
      },
      Group: {
        type: "object",
        properties: {
          id: { type: "integer" },
          name: { type: "string" },
          currency: { type: "string", example: "GBP" },
          createdBy: { type: "integer" },
          createdAt: { type: "string", format: "date-time" },
          members: { type: "array", items: ref("Member") },
        },
      },
      Split: {
        oneOf: [
          {
            title: "Equal",
            type: "object",
            required: ["type", "memberIds"],
            properties: {
              type: { const: "equal" },
              memberIds: {
                type: "array",
                items: { type: "integer" },
                minItems: 1,
              },
            },
          },
          {
            title: "Exact amounts",
            type: "object",
            required: ["type", "shares"],
            properties: {
              type: { const: "exact" },
              shares: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    memberId: { type: "integer" },
                    amount: { type: "integer" },
                  },
                },
              },
            },
          },
          {
            title: "Percentages",
            type: "object",
            required: ["type", "shares"],
            properties: {
              type: { const: "percentage" },
              shares: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    memberId: { type: "integer" },
                    percent: { type: "number" },
                  },
                },
              },
            },
          },
        ],
        discriminator: { propertyName: "type" },
      },
      NewExpense: {
        type: "object",
        required: ["description", "amount", "paidBy", "split"],
        properties: {
          description: { type: "string", maxLength: 120 },
          amount: {
            type: "integer",
            minimum: 1,
            description: "Minor units (pennies)",
          },
          paidBy: { type: "integer", description: "Member id" },
          date: { type: "string", format: "date" },
          split: ref("Split"),
        },
        example: {
          description: "Cabin for the weekend",
          amount: 30000,
          paidBy: 1,
          date: "2026-12-05",
          split: { type: "equal", memberIds: [1, 2, 3] },
        },
      },
      Expense: {
        type: "object",
        properties: {
          id: { type: "integer" },
          description: { type: "string" },
          amount: { type: "integer" },
          paidBy: { type: "integer" },
          splitType: { type: "string", enum: ["equal", "exact", "percentage"] },
          date: { type: "string", format: "date" },
          createdAt: { type: "string", format: "date-time" },
          shares: {
            type: "array",
            items: {
              type: "object",
              properties: {
                memberId: { type: "integer" },
                amount: { type: "integer" },
              },
            },
          },
        },
      },
      Payment: {
        type: "object",
        properties: {
          id: { type: "integer" },
          from: { type: "integer" },
          to: { type: "integer" },
          amount: { type: "integer" },
          date: { type: "string", format: "date" },
        },
      },
      Balances: {
        type: "object",
        properties: {
          currency: { type: "string" },
          members: {
            type: "array",
            items: {
              type: "object",
              properties: {
                memberId: { type: "integer" },
                name: { type: "string" },
                paid: { type: "integer" },
                share: { type: "integer" },
                sent: { type: "integer" },
                received: { type: "integer" },
                balance: {
                  type: "integer",
                  description: "Positive: is owed money",
                },
                balanceFormatted: { type: "string", example: "£42.50" },
              },
            },
          },
        },
      },
      SettleUp: {
        type: "object",
        properties: {
          currency: { type: "string" },
          transferCount: { type: "integer" },
          transfers: {
            type: "array",
            items: {
              type: "object",
              properties: {
                from: {
                  type: "object",
                  properties: {
                    memberId: { type: "integer" },
                    name: { type: "string" },
                  },
                },
                to: {
                  type: "object",
                  properties: {
                    memberId: { type: "integer" },
                    name: { type: "string" },
                  },
                },
                amount: { type: "integer" },
                amountFormatted: { type: "string" },
              },
            },
          },
        },
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths: {
    "/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Create an account",
        security: [],
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["email", "name", "password"],
            properties: {
              email: { type: "string", format: "email" },
              name: { type: "string" },
              password: { type: "string", minLength: 8 },
            },
            example: {
              email: "ava@example.test",
              name: "Ava",
              password: "correct-horse-battery",
            },
          }),
        },
        responses: {
          "201": { description: "Created", content: json(ref("AuthResult")) },
          "400": errorResponse("Validation error"),
          "409": errorResponse("Email already used"),
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Sign in and get a token",
        security: [],
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["email", "password"],
            properties: {
              email: { type: "string" },
              password: { type: "string" },
            },
            example: { email: "ava@example.test", password: "password123" },
          }),
        },
        responses: {
          "200": { description: "Signed in", content: json(ref("AuthResult")) },
          "401": errorResponse("Email or password is incorrect"),
        },
      },
    },
    "/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "The signed-in user",
        responses: {
          "200": {
            description: "OK",
            content: json({
              type: "object",
              properties: { user: ref("User") },
            }),
          },
          "401": common["401"],
        },
      },
    },
    "/groups": {
      get: {
        tags: ["Groups"],
        summary: "Groups you are in",
        responses: { "200": { description: "OK" }, "401": common["401"] },
      },
      post: {
        tags: ["Groups"],
        summary: "Create a group (you are added as the first member)",
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["name"],
            properties: {
              name: { type: "string" },
              currency: { type: "string", default: "GBP" },
              members: { type: "array", items: { type: "string" } },
            },
            example: {
              name: "Lake District trip",
              currency: "GBP",
              members: ["Ben", "Chloe"],
            },
          }),
        },
        responses: {
          "201": { description: "Created", content: json(ref("Group")) },
          "400": common["400"],
          "401": common["401"],
        },
      },
    },
    "/groups/{groupId}": {
      parameters: [groupId],
      get: {
        tags: ["Groups"],
        summary: "A group with its members",
        responses: {
          "200": { description: "OK", content: json(ref("Group")) },
          ...common,
        },
      },
      delete: {
        tags: ["Groups"],
        summary: "Delete a group (creator only)",
        responses: {
          "204": { description: "Deleted" },
          "403": errorResponse("Not the creator"),
          ...common,
        },
      },
    },
    "/groups/{groupId}/members": {
      parameters: [groupId],
      post: {
        tags: ["Groups"],
        summary: "Add a member (optionally linked to an account by email)",
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["name"],
            properties: {
              name: { type: "string" },
              email: { type: "string", format: "email" },
            },
          }),
        },
        responses: {
          "201": { description: "Added", content: json(ref("Member")) },
          "409": errorResponse("Name or account already in the group"),
          ...common,
        },
      },
    },
    "/groups/{groupId}/members/{memberId}": {
      parameters: [groupId, memberId],
      delete: {
        tags: ["Groups"],
        summary: "Remove a member who has no expenses or payments",
        responses: {
          "204": { description: "Removed" },
          "409": errorResponse("Member is in use"),
          ...common,
        },
      },
    },
    "/groups/{groupId}/expenses": {
      parameters: [groupId],
      get: {
        tags: ["Expenses"],
        summary: "Expenses, newest first",
        responses: { "200": { description: "OK" }, ...common },
      },
      post: {
        tags: ["Expenses"],
        summary: "Add an expense with an equal, exact or percentage split",
        description:
          "Shares always add up to the amount. Equal and percentage splits use the largest " +
          "remainder method, so 10.00 split three ways is 3.34 + 3.33 + 3.33.",
        requestBody: { required: true, content: json(ref("NewExpense")) },
        responses: {
          "201": { description: "Created", content: json(ref("Expense")) },
          "422": errorResponse("The split does not add up"),
          ...common,
        },
      },
    },
    "/groups/{groupId}/expenses/{expenseId}": {
      parameters: [groupId, expenseId],
      get: {
        tags: ["Expenses"],
        summary: "One expense with its shares",
        responses: {
          "200": { description: "OK", content: json(ref("Expense")) },
          ...common,
        },
      },
      delete: {
        tags: ["Expenses"],
        summary: "Delete an expense",
        responses: { "204": { description: "Deleted" }, ...common },
      },
    },
    "/groups/{groupId}/balances": {
      parameters: [groupId],
      get: {
        tags: ["Settle up"],
        summary: "Net balance of each member",
        responses: {
          "200": { description: "OK", content: json(ref("Balances")) },
          ...common,
        },
      },
    },
    "/groups/{groupId}/settle-up": {
      parameters: [groupId],
      get: {
        tags: ["Settle up"],
        summary: "Who pays whom, with the fewest transfers",
        responses: {
          "200": { description: "OK", content: json(ref("SettleUp")) },
          ...common,
        },
      },
    },
    "/groups/{groupId}/payments": {
      parameters: [groupId],
      get: {
        tags: ["Settle up"],
        summary: "Recorded payments",
        responses: { "200": { description: "OK" }, ...common },
      },
      post: {
        tags: ["Settle up"],
        summary: "Record that one member paid another back",
        requestBody: {
          required: true,
          content: json({
            type: "object",
            required: ["from", "to", "amount"],
            properties: {
              from: { type: "integer" },
              to: { type: "integer" },
              amount: { type: "integer" },
              date: { type: "string", format: "date" },
            },
          }),
        },
        responses: {
          "201": { description: "Recorded", content: json(ref("Payment")) },
          ...common,
        },
      },
    },
  },
} as const;
