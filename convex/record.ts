import type { MutationCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";

type Line = Omit<Doc<"audit">, "_id" | "_creationTime">;

// Every change of state writes its line in the same transaction. No function
// updates or deletes one. Names are kept as they were that day, so somebody who
// changes theirs cannot change what older lines say. `was` gives the old name.
export async function record(
  ctx: MutationCtx,
  entry: Omit<Line, "names">,
  was: Line["names"] = {},
) {
  const { actor, member, tool } = entry;
  const person = async (id: Id<"members">) =>
    (await ctx.db.get("members", id))?.alias;
  await ctx.db.insert("audit", {
    ...entry,
    names: {
      actor:
        actor === "system" || actor === "operator"
          ? undefined
          : await person(actor),
      member: member && (await person(member)),
      tool: tool && (await ctx.db.get("tools", tool))?.name,
      ...was,
    },
  });
}
