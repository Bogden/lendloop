import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Status } from "../lib/board";

// A per-tool ceiling keeps an atomic removal / conflict fan-out bounded.
export const maxPending = 40;
export function pending(ctx: MutationCtx, tool: Id<"tools">) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("tool", tool).eq("status", "requested"))
    .take(maxPending);
}
export async function transition(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: Status,
  actor: Id<"members">,
) {
  const now = Date.now();
  await ctx.db.patch("loans", loan._id, { status, changed: now });
  const recipient =
    status === "requested" || status === "withdrawn"
      ? loan.lender
      : loan.borrower;
  const event = await ctx.db.insert("events", {
    loan: loan._id,
    actor,
    recipient,
    status,
    state: "queued",
    attempts: 0,
    nextAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.delivery.send, { event });
}
