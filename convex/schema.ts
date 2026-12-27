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
    subject: v.string(),
    alias: v.string(),
    trusted: v.boolean(),
  }).index("by_subject", ["subject"]),
  tools: defineTable({ ...fields, owner: person, removed: v.boolean() })
    .index("by_live", ["removed"])
    .index("by_category", ["removed", "category"])
    .index("by_owner", ["owner", "removed"]),
  loans: defineTable({
    tool: v.id("tools"),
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
    .index("by_due", ["status", "end"])
    .index("by_change", ["changed"]),
  // Immutable business facts plus the delivery state. A callback names an
  // existing event, never a user, loan, or requested business transition.
  events: defineTable({
    loan: v.id("loans"),
    status,
    recipient: person,
    actor: person,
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
    actor: person,
    tool: v.id("tools"),
    action: v.union(
      v.literal("listed"),
      v.literal("edited"),
      v.literal("removed"),
      v.literal("trusted"),
      v.literal("untrusted"),
    ),
  }),
  runs: defineTable({
    key: v.string(),
    source: v.union(v.literal("requests"), v.literal("overdue")),
    result: v.union(v.literal("completed"), v.literal("failed")),
  })
    .index("by_key", ["key"])
    .index("by_result", ["result"]),
});
