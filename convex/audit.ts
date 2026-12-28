import { paginationOptsValidator } from "convex/server";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import { bounded, requireAdmin } from "./access";

type Entry = Omit<Doc<"audit">, "_id" | "_creationTime">;

// Every change of state writes its line in the same transaction. No function
// updates or deletes one.
export const record = (ctx: MutationCtx, entry: Entry) =>
  ctx.db.insert("audit", entry);

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const result = await ctx.db
      .query("audit")
      .order("desc")
      .paginate(bounded(paginationOpts));
    const page = await Promise.all(
      result.page.map(async (line) => {
        const tool = line.tool && (await ctx.db.get("tools", line.tool));
        return {
          id: line._id,
          at: line._creationTime,
          actor:
            line.actor === "system" || line.actor === "operator"
              ? line.actor
              : await alias(ctx, line.actor),
          action: line.action,
          tool: tool ? tool.name : null,
          member: line.member ? await alias(ctx, line.member) : null,
          fields: line.fields ?? [],
        };
      }),
    );
    return { ...result, page };
  },
});

const alias = async (ctx: QueryCtx, id: Id<"members">) =>
  (await ctx.db.get("members", id))?.alias ?? "Former member";
