import { z } from "zod";

/** Money is sent and returned in minor units: 1250 means £12.50. */
const amount = z
  .number({ error: "Must be a number of pennies" })
  .int("Must be a whole number of pennies, e.g. 1250 for 12.50")
  .positive("Must be more than zero")
  .max(100_000_000, "Must be at most 1,000,000.00");

const id = z.number().int().positive();

const isoDate = z.iso.date("Must be a date like 2026-12-08");

export const registerSchema = z.object({
  email: z.email("Must be a valid email address").max(254),
  name: z.string().trim().min(1, "Name is required").max(80),
  password: z.string().min(8, "Use at least 8 characters").max(128),
});

export const loginSchema = z.object({
  email: z.email("Must be a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/, "Use a 3-letter currency code such as GBP")
    .default("GBP"),
  /** Extra people to add straight away (the creator is always added). */
  members: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
});

export const addMemberSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(80),
  /** Optional: link the member to an existing account so they can see the group. */
  email: z.email("Must be a valid email address").optional(),
});

export const splitSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("equal"),
    memberIds: z.array(id).min(1, "Choose at least one member"),
  }),
  z.object({
    type: z.literal("exact"),
    shares: z
      .array(
        z.object({
          memberId: id,
          amount: z.number().int("Must be a whole number of pennies").min(0),
        }),
      )
      .min(1, "Add at least one share"),
  }),
  z.object({
    type: z.literal("percentage"),
    shares: z
      .array(z.object({ memberId: id, percent: z.number().min(0).max(100) }))
      .min(1, "Add at least one share"),
  }),
]);

export const createExpenseSchema = z.object({
  description: z.string().trim().min(1, "Description is required").max(120),
  amount,
  paidBy: id,
  date: isoDate.optional(),
  split: splitSchema,
});

export const createPaymentSchema = z
  .object({
    from: id,
    to: id,
    amount,
    date: isoDate.optional(),
  })
  .refine((p) => p.from !== p.to, {
    message: "A member cannot pay themselves",
    path: ["to"],
  });

export const idParam = z.coerce.number().int().positive();

export type RegisterInput = z.infer<typeof registerSchema>;
export type CreateGroupInput = z.infer<typeof createGroupSchema>;
export type AddMemberInput = z.infer<typeof addMemberSchema>;
export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
