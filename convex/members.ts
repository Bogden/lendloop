import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import { record } from "./record";
import { reject } from "./access";

// Nobody can reach this from a browser. Whoever holds the deploy key runs
//   npx convex run members:setRole '{"user":"user_2abc…","role":"admin"}'
export const setRole = internalMutation({
  args: {
    user: v.string(),
    role: v.union(v.literal("user"), v.literal("admin")),
  },
  handler: async (ctx, { user, role }) => {
    const issuer = process.env.CLERK_JWT_ISSUER_DOMAIN;
    if (!issuer) return reject("Set CLERK_JWT_ISSUER_DOMAIN first.");
    const token = issuer + "|" + user;
    const known = await ctx.db
      .query("members")
      .withIndex("by_token", (q) => q.eq("token", token))
      .unique();
    if (known) await ctx.db.patch("members", known._id, { role });
    const member =
      known?._id ??
      (await ctx.db.insert("members", {
        token,
        alias: "Neighbor",
        role,
        trusted: false,
      }));
    await record(ctx, {
      actor: "operator",
      member,
      action: role === "admin" ? "made admin" : "made user",
    });
  },
});
