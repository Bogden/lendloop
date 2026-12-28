import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { day } from "../lib/board";
import { messages, reminder } from "../lib/messages";

export const acknowledge = internalMutation({
  args: { event: v.string(), message: v.string() },
  handler: async (ctx, { event, message }) => {
    const id = ctx.db.normalizeId("events", event);
    const item = id && (await ctx.db.get("events", id));
    if (!item) return "missing";
    // Automation may say that our words were sent, never write its own.
    if (message !== messages[item.status]) return "invalid";
    if (item.state === "sent") return "duplicate";
    if (!item.attempts) return "invalid"; // nobody asked for this delivery yet
    // The logged mock delivery and its receipt are the same transaction.
    await ctx.db.insert("notices", {
      key: event,
      loan: item.loan,
      recipient: item.recipient,
      message,
      kind: "notification",
    });
    await ctx.db.patch("events", item._id, { state: "sent", issue: undefined });
    return "recorded";
  },
});

export const overdue = internalQuery({
  args: {},
  handler: async (ctx) => {
    const today = day();
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_due", (q) => q.eq("status", "approved").lt("end", today))
      .take(501);
    if (loans.length > 500)
      throw Error("Overdue sweep exceeds single-batch limit");
    return { items: loans.map((l) => ({ loan: l._id, day: today })) };
  },
});

export const remind = internalMutation({
  args: { loan: v.string(), day: v.string(), message: v.string() },
  handler: async (ctx, args) => {
    const id = ctx.db.normalizeId("loans", args.loan);
    const loan = id && (await ctx.db.get("loans", id));
    if (!loan) return "missing";
    if (args.message !== reminder) return "invalid";
    const key = loan._id + "/" + args.day;
    const previous = await ctx.db
      .query("notices")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (previous) return "duplicate";
    // Recheck under the write transaction. A return may race the n8n loop.
    if (
      loan.status !== "approved" ||
      args.day !== day() ||
      loan.end >= args.day
    )
      return "skipped";
    await ctx.db.insert("notices", {
      key,
      loan: loan._id,
      recipient: loan.borrower,
      message: args.message,
      kind: "reminder",
    });
    return "recorded";
  },
});

export const recordRun = internalMutation({
  args: {
    run: v.string(),
    source: v.union(v.literal("requests"), v.literal("overdue")),
    result: v.union(v.literal("failed"), v.literal("completed")),
  },
  handler: async (ctx, { run, source, result }) => {
    const key = [source, result, run].join("/");
    const previous = await ctx.db
      .query("runs")
      .withIndex("by_key", (q) => q.eq("key", key))
      .unique();
    if (previous) return "duplicate";
    await ctx.db.insert("runs", { key, source, result });
    return "recorded";
  },
});
