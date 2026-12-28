import { paginationOptsValidator } from "convex/server";
import { query } from "./_generated/server";
import { bounded, requireAdmin } from "./access";

// Four characters of the member's ID. Two people may both be called Sam.
const code = (id?: string) => (id && id.length > 12 ? id.slice(4, 8) : null);

export const list = query({
  args: { paginationOpts: paginationOptsValidator },
  handler: async (ctx, { paginationOpts }) => {
    await requireAdmin(ctx);
    const result = await ctx.db
      .query("audit")
      .order("desc")
      .paginate(bounded(paginationOpts));
    return {
      ...result,
      page: result.page.map((line) => ({
        id: line._id,
        at: line._creationTime,
        actor: line.names.actor ?? line.actor,
        action: line.action,
        tool: line.names.tool ?? null,
        member: line.names.member ?? null,
        own: line.member === line.actor,
        codes: [code(line.actor), code(line.member)],
        fields: line.fields ?? [],
      })),
    };
  },
});
