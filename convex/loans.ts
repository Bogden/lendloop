import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { day, invalidRange, overlaps, type Range } from "../lib/board";
import {
  internalMutation,
  mutation,
  query,
  type MutationCtx,
} from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { bounded, liveTool, participant, viewer, reject } from "./access";
import { maxPending, maxPerBorrower, open, transition } from "./transitions";

// Approved intervals do not overlap. Check the predecessor of the proposed
// end and the earliest unreturned loan. Both reads join the write transaction.
async function canBook(ctx: MutationCtx, tool: Id<"tools">, dates: Range) {
  const today = day();
  const issue = invalidRange(dates, today);
  if (issue) reject(issue);
  const approved = () =>
    ctx.db
      .query("loans")
      .withIndex("by_tool", (q) =>
        q.eq("tool", tool).eq("status", "approved").lte("start", dates.end),
      );
  const first = await approved().first();
  if (first && first.end < today)
    reject("This tool is overdue. Try again after it comes back.");
  const last = await approved().order("desc").first();
  if (last && overlaps(last, dates))
    reject("These dates are already booked. Choose different days.");
}

export const request = mutation({
  args: { tool: v.id("tools"), start: v.string(), end: v.string() },
  handler: async (ctx, { tool, ...dates }) => {
    const borrower = await participant(ctx);
    const { owner: lender, name, category } = await liveTool(ctx, tool);
    if (borrower === lender) reject("You already own this tool.");
    await canBook(ctx, tool, dates);
    const queue = await open(ctx, tool, "requested").take(maxPending);
    const own = queue.filter((r) => r.borrower === borrower);
    if (own.some((r) => overlaps(r, dates)))
      reject("You already requested these dates.");
    if (own.length >= maxPerBorrower)
      reject(
        "You have three open requests for this tool. Wait for an answer or withdraw one.",
      );
    if (queue.length === maxPending)
      reject("This lender’s request queue is full. Try again later.");
    const id = await ctx.db.insert("loans", {
      tool,
      name,
      category,
      borrower,
      lender,
      ...dates,
      status: "requested",
      changed: Date.now(),
    });
    const loan = (await ctx.db.get("loans", id))!;
    await transition(ctx, loan, "requested", borrower);
    return id;
  },
});

// The whole life of a loan. Who may move it, from which state, and when.
type Party = "lender" | "borrower";
const moves: Record<
  "approved" | "declined" | "withdrawn" | "cancelled" | "returned",
  { from: Doc<"loans">["status"]; by: Party[]; once?: "started" | "ahead" }
> = {
  approved: { from: "requested", by: ["lender"] },
  declined: { from: "requested", by: ["lender"] },
  withdrawn: { from: "requested", by: ["borrower"] },
  cancelled: { from: "approved", by: ["lender", "borrower"], once: "ahead" },
  returned: { from: "approved", by: ["lender"], once: "started" },
};

export const act = mutation({
  args: {
    id: v.id("loans"),
    action: v.union(
      v.literal("approved"),
      v.literal("declined"),
      v.literal("withdrawn"),
      v.literal("cancelled"),
      v.literal("returned"),
    ),
  },
  handler: async (ctx, { id, action }) => {
    const actor = await participant(ctx);
    const loan = await ctx.db.get("loans", id);
    const { from, by, once } = moves[action];
    // A stranger gets the same answer for a loan that exists and one that doesn't.
    if (!loan || !by.some((party) => loan[party] === actor))
      return reject("You cannot act on this request.");
    if (loan.status !== from) reject("This request has already changed.");
    const started = loan.start <= day();
    if (once === "started" && !started)
      reject("This loan has not started yet. Cancel it instead.");
    if (once === "ahead" && started)
      reject("This loan has started. The lender records the return.");
    if (action === "approved") {
      await liveTool(ctx, loan.tool);
      await canBook(ctx, loan.tool, loan);
      const queue = await open(ctx, loan.tool, "requested").take(maxPending);
      for (const other of queue)
        if (other._id !== id && overlaps(other, loan))
          await transition(ctx, other, "declined", actor);
    }
    await transition(ctx, loan, action, actor);
  },
});

// Close requests whose first day went by without an answer. Left alone they
// would hold a place in the lender's queue for ever.
export const expire = internalMutation({
  args: {},
  handler: async (ctx) => {
    const stale = await ctx.db
      .query("loans")
      .withIndex("by_start", (q) =>
        q.eq("status", "requested").lt("start", day()),
      )
      .take(200);
    for (const loan of stale) await transition(ctx, loan, "expired", "system");
  },
});

export const list = query({
  args: {
    view: v.union(
      v.literal("borrowing"),
      v.literal("incoming"),
      v.literal("all"),
    ),
    paginationOpts: paginationOptsValidator,
  },
  handler: async (ctx, { view, paginationOpts }) => {
    const { admin, member } = await viewer(ctx);
    if (view === "all" && !admin)
      reject("Only an administrator can see all loans.");
    if (!member && view !== "all")
      return { page: [], isDone: true, continueCursor: "" };
    const loans = ctx.db.query("loans");
    const selection =
      view === "all"
        ? loans.withIndex("by_change")
        : view === "borrowing"
          ? loans.withIndex("by_borrower", (q) => q.eq("borrower", member!._id))
          : loans.withIndex("by_lender", (q) => q.eq("lender", member!._id));
    const result = await selection
      .order("desc")
      .paginate(bounded(paginationOpts));
    const rows = await Promise.all(
      result.page.map(async (loan) => {
        const [tool, lender, borrower, events, notices] = await Promise.all([
          ctx.db.get("tools", loan.tool),
          ctx.db.get("members", loan.lender),
          ctx.db.get("members", loan.borrower),
          ctx.db
            .query("events")
            .withIndex("by_loan", (q) => q.eq("loan", loan._id))
            .order("desc")
            .take(3),
          ctx.db
            .query("notices")
            .withIndex("by_loan", (q) => q.eq("loan", loan._id))
            .order("desc")
            .take(3),
        ]);
        return {
          id: loan._id,
          name: loan.name,
          category: loan.category,
          removed: tool!.removed,
          start: loan.start,
          end: loan.end,
          status: loan.status,
          lender: lender!.alias,
          borrower: borrower!.alias,
          events: events.map((e) => ({
            status: e.status,
            state: e.state,
            attempts: e.attempts,
            at: e._creationTime,
          })),
          notices: notices.map((n) => ({
            at: n._creationTime,
            kind: n.kind,
            message: n.recipient === member?._id ? n.message : null,
          })),
        };
      }),
    );
    return { ...result, page: rows };
  },
});
