import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { day } from "../lib/board";
import { mutation, query } from "./_generated/server";
import type { QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { fields } from "./schema";
import { liveTool, participant, requireAdmin, viewer, reject } from "./access";
import { pending, transition } from "./transitions";

export const me = query({
  args: {},
  handler: async (ctx) => {
    const user = await viewer(ctx);
    return {
      alias: user.member?.alias ?? user.alias,
      role: user.admin ? ("admin" as const) : ("user" as const),
    };
  },
});

async function nextLoan(ctx: QueryCtx, tool: Id<"tools">) {
  return ctx.db
    .query("loans")
    .withIndex("by_tool", (q) => q.eq("tool", tool).eq("status", "approved"))
    .first();
}

// A day change makes an open tab resubscribe. Never use client time for access.
const page = {
  paginationOpts: paginationOptsValidator,
  refreshDay: v.optional(v.string()),
};
export const available = query({
  args: page,
  handler: async (ctx, { paginationOpts }) => {
    const result = await ctx.db
      .query("tools")
      .withIndex("by_live", (q) => q.eq("removed", false))
      .order("desc")
      .paginate(paginationOpts);
    const today = day();
    const visible = await Promise.all(
      result.page.map(async (tool) => {
        const booking = await nextLoan(ctx, tool._id);
        if (booking && booking.start <= today) return null;
        // A deliberate projection, never spread a database document here.
        return { name: tool.name, category: tool.category };
      }),
    );
    return { ...result, page: visible.filter((t) => t !== null) };
  },
});

export const list = query({
  args: { ...page, mine: v.boolean(), category: v.optional(fields.category) },
  handler: async (ctx, { paginationOpts, mine, category }) => {
    const { member } = await viewer(ctx);
    if (mine && !member) return { page: [], isDone: true, continueCursor: "" };
    const tools = ctx.db.query("tools");
    const selection = mine
      ? tools.withIndex("by_owner", (q) =>
          q.eq("owner", member!._id).eq("removed", false),
        )
      : category
        ? tools.withIndex("by_category", (q) =>
            q.eq("removed", false).eq("category", category),
          )
        : tools.withIndex("by_live", (q) => q.eq("removed", false));
    const result = await selection.order("desc").paginate(paginationOpts);
    const today = day();
    const rows = await Promise.all(
      result.page.map(async (tool) => {
        const [owner, next] = await Promise.all([
          ctx.db.get("members", tool.owner),
          nextLoan(ctx, tool._id),
        ]);
        const overdue = next && next.end < today;
        return {
          id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          mine: tool.owner === member?._id,
          alias: owner!.alias,
          trusted: owner!.trusted,
          availability: overdue
            ? ("overdue" as const)
            : next && next.start <= today
              ? ("out" as const)
              : ("available" as const),
          booking:
            next && !overdue ? { start: next.start, end: next.end } : null,
        };
      }),
    );
    return { ...result, page: rows };
  },
});

function clean(
  input: Pick<Doc<"tools">, "name" | "description" | "category" | "condition">,
) {
  const name = input.name.trim(),
    description = input.description.trim();
  if (!name || name.length > 60 || /[\u0000-\u001f]/.test(name))
    reject("Use a tool name of 1 to 60 characters on one line.");
  if (!description || description.length > 240)
    reject("Describe the tool in 1 to 240 characters.");
  return {
    name,
    description,
    category: input.category,
    condition: input.condition,
  };
}

export const create = mutation({
  args: fields,
  handler: async (ctx, args) => {
    const actor = await participant(ctx);
    const tool = await ctx.db.insert("tools", {
      ...clean(args),
      owner: actor,
      removed: false,
    });
    await ctx.db.insert("audit", { tool, actor, action: "listed" });
    return tool;
  },
});
export const edit = mutation({
  args: { id: v.id("tools"), ...fields },
  handler: async (ctx, { id, ...args }) => {
    const actor = await participant(ctx);
    const tool = await liveTool(ctx, id);
    if (tool.owner !== actor) reject("Only the lender can edit this listing.");
    await ctx.db.patch("tools", id, clean(args));
    await ctx.db.insert("audit", { tool: id, actor, action: "edited" });
  },
});
export const remove = mutation({
  args: { id: v.id("tools") },
  handler: async (ctx, { id }) => {
    const { admin } = await viewer(ctx);
    const actor = await participant(ctx);
    const tool = await liveTool(ctx, id);
    if (!admin && tool.owner !== actor)
      reject("You cannot remove another lender’s listing.");
    // Keep approved loans returnable and the history readable after removal.
    await ctx.db.patch("tools", id, { removed: true });
    for (const loan of await pending(ctx, id))
      await transition(ctx, loan, "declined", actor);
    await ctx.db.insert("audit", { tool: id, actor, action: "removed" });
  },
});
export const trust = mutation({
  args: { id: v.id("tools"), trusted: v.boolean() },
  handler: async (ctx, { id, trusted }) => {
    await requireAdmin(ctx);
    const actor = await participant(ctx);
    const { owner } = await liveTool(ctx, id);
    if (owner === actor) reject("A different administrator must verify you.");
    await ctx.db.patch("members", owner, { trusted });
    await ctx.db.insert("audit", {
      tool: id,
      actor,
      action: trusted ? "trusted" : "untrusted",
    });
  },
});
