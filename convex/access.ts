import { ConvexError } from "convex/values";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";

export function reject(message: string): never {
  throw new ConvexError(message);
}

export async function viewer(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return reject("Sign in to use the board.");
  const member = await ctx.db
    .query("members")
    .withIndex("by_subject", (q) => q.eq("subject", identity.subject))
    .unique();
  return {
    subject: identity.subject,
    member,
    alias: identity.givenName?.trim().slice(0, 28) || "Neighbor",
    admin:
      !!process.env.ADMIN_SUBJECT &&
      identity.subject === process.env.ADMIN_SUBJECT,
  };
}
export async function participant(ctx: MutationCtx) {
  const me = await viewer(ctx);
  if (me.member) return me.member._id;
  return ctx.db.insert("members", {
    subject: me.subject,
    alias: me.alias,
    trusted: false,
  });
}
export async function requireAdmin(ctx: QueryCtx) {
  const me = await viewer(ctx);
  if (!me.admin) reject("Only an administrator can do that.");
  return me;
}
export async function liveTool(ctx: QueryCtx, id: Id<"tools">) {
  const tool = await ctx.db.get("tools", id);
  if (!tool || tool.removed)
    return reject("That listing is no longer available.");
  return tool;
}
