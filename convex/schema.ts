import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { categories, conditions, states } from "../lib/board";

export const fields = {
  name: v.string(),
  category: v.union(...categories.map((c) => v.literal(c))),
  condition: v.union(...conditions.map((c) => v.literal(c))),
  description: v.string(),
};
const status = v.union(...states.map((s) => v.literal(s)));
const person = v.id("members");
export default defineSchema({
  members: defineTable({
    token: v.string(),
    alias: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
    trusted: v.boolean(),
  }).index("by_token", ["token"]),
  tools: defineTable({ ...fields, owner: person, removed: v.boolean() })
    .index("by_live", ["removed"])
    .index("by_category", ["removed", "category"])
    .index("by_owner", ["owner", "removed"]),
  loans: defineTable({
    tool: v.id("tools"),
    // What was agreed. A later edit of the listing does not rewrite it.
    name: fields.name,
    category: fields.category,
    borrower: person,
    lender: person,
    start: v.string(),
    end: v.string(),
    status,
    changed: v.number(),
  })
    .index("by_tool", ["tool", "status", "start"])
    .index("by_borrower", ["borrower", "changed"])
    .index("by_lender", ["lender", "changed"])
    .index("by_waiting", ["lender", "status"])
    .index("by_due", ["status", "end"])
    .index("by_start", ["status", "start"])
    .index("by_change", ["changed"]),
  // One row per notification, written with the change it announces. A callback
  // may name an event. It never names a person or asks for a change to a loan.
  events: defineTable({
    loan: v.id("loans"),
    status,
    recipient: person,
    state: v.union(
      v.literal("queued"),
      v.literal("sending"),
      v.literal("sent"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    nextAt: v.number(),
    issue: v.optional(v.string()),
  })
    .index("by_loan", ["loan"])
    .index("by_next", ["state", "nextAt"]),
  notices: defineTable({
    key: v.string(),
    loan: v.id("loans"),
    recipient: person,
    message: v.string(),
    kind: v.union(v.literal("notification"), v.literal("reminder")),
  })
    .index("by_key", ["key"])
    .index("by_loan", ["loan"]),
  audit: defineTable({
    actor: v.union(person, v.literal("system"), v.literal("operator")),
    action: v.union(
      status,
      ...(
        [
          "listed",
          "edited",
          "removed",
          "trusted",
          "untrusted",
          "made admin",
          "made user",
          "retried a notice",
          "asked for the daily check",
          "joined",
          "renamed",
        ] as const
      ).map((action) => v.literal(action)),
    ),
    tool: v.optional(v.id("tools")),
    member: v.optional(person),
    // Names of the fields that changed, not their old and new text.
    fields: v.optional(v.array(v.string())),
    // What these three were called at the time.
    names: v.object({
      actor: v.optional(v.string()),
      member: v.optional(v.string()),
      tool: v.optional(v.string()),
    }),
  }),
  runs: defineTable({
    key: v.string(),
    source: v.union(v.literal("requests"), v.literal("overdue")),
    result: v.union(v.literal("completed"), v.literal("failed")),
  })
    .index("by_key", ["key"])
    .index("by_result", ["result"]),
});
