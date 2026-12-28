import { ConvexError } from "convex/values";
import type { PaginationOptions } from "convex/server";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import type { Id } from "./_generated/dataModel";
import { record } from "./record";

export function reject(message: string): never {
  throw new ConvexError(message);
}

// Who is asking. The token says who, the database says what they may do. A role
// kept here can be taken away at once, where one inside a token lives on until
// the token expires.
export async function viewer(ctx: QueryCtx) {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) return reject("Sign in to use the board.");
  const token = identity.tokenIdentifier; // issuer and subject together
  const member = await ctx.db
    .query("members")
    .withIndex("by_token", (q) => q.eq("token", token))
    .unique();
  return {
    token,
    member,
    alias: identity.givenName?.trim().slice(0, 28) || "Neighbor",
    admin: member?.role === "admin",
  };
}

// The first write creates the member. Looking around leaves nothing behind.
export async function participant(ctx: MutationCtx) {
  const { member, token, alias } = await viewer(ctx);
  if (!member) {
    const id = await ctx.db.insert("members", {
      token,
      alias,
      role: "user",
      trusted: false,
    });
    await record(ctx, { actor: id, action: "joined" });
    return id;
  }
  if (alias !== "Neighbor" && alias !== member.alias) {
    const id = member._id;
    await ctx.db.patch("members", id, { alias });
    const line = { actor: id, member: id, action: "renamed" as const };
    await record(ctx, line, { actor: member.alias });
  }
  return member._id;
}

export async function requireAdmin(ctx: QueryCtx) {
  const { admin, member } = await viewer(ctx);
  if (!admin || !member) return reject("Only an administrator can do that.");
  return member._id;
}

// For an admin's writes, which also bring the admin's own name up to date.
export async function adminParticipant(ctx: MutationCtx) {
  await requireAdmin(ctx);
  return participant(ctx);
}

export async function liveTool(ctx: QueryCtx, id: Id<"tools">) {
  const tool = await ctx.db.get("tools", id);
  if (!tool || tool.removed)
    return reject("That listing is no longer available.");
  return tool;
}

// The caller asks for a page size. The server decides.
export const bounded = (page: PaginationOptions): PaginationOptions => ({
  ...page,
  numItems: Math.min(Math.max(1, Math.floor(page.numItems)), 50),
});
