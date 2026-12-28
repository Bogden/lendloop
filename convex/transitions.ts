import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Status } from "../lib/board";
import { record } from "./record";

// A ceiling per tool keeps the work of one approval or removal bounded. The
// share per borrower keeps one neighbor from filling the whole queue.
export const maxPending = 40;
export const maxPerBorrower = 3;

export function open(
  ctx: MutationCtx,
  tool: Id<"tools">,
  status: "requested" | "approved",
) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("tool", tool).eq("status", status));
}

// The loan, its line in the audit log, the notification and the job that sends
// it are one transaction. Either all four exist or none does.
export async function transition(
  ctx: MutationCtx,
  loan: Doc<"loans">,
  status: Status,
  actor: Id<"members"> | "system",
) {
  const now = Date.now();
  await ctx.db.patch("loans", loan._id, { status, changed: now });
  const toLender =
    status === "requested" ||
    status === "withdrawn" ||
    (status === "cancelled" && actor === loan.borrower);
  const recipient = toLender ? loan.lender : loan.borrower;
  await record(ctx, {
    actor,
    action: status,
    tool: loan.tool,
    member: recipient,
  });
  const event = await ctx.db.insert("events", {
    loan: loan._id,
    recipient,
    status,
    state: "queued",
    attempts: 0,
    nextAt: now,
  });
  await ctx.scheduler.runAfter(0, internal.delivery.send, { event });
}
