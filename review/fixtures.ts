// Copied only into a throwaway local deployment by the review launcher.
import { internalMutation } from "../convex/_generated/server";
import { transition } from "../convex/transitions";
import { day, offset, type Category, type Condition } from "../lib/board";
import type { Id } from "../convex/_generated/dataModel";

export const load = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (await ctx.db.query("members").first()) return;
    const person = (
      alias: string,
      role: "user" | "admin" = "user",
      trusted = false,
    ) =>
      ctx.db.insert("members", {
        token: "https://review.lendloop.invalid|review-" + alias,
        alias,
        role,
        trusted,
      });
    const maya = await person("Maya", "user", true),
      theo = await person("Theo"),
      sam = await person("Sam", "admin");
    const add = (
      owner: Id<"members">,
      name: string,
      category: Category,
      condition: Condition,
      description: string,
    ) =>
      ctx.db.insert("tools", {
        name,
        owner,
        category,
        condition,
        description,
        removed: false,
      });
    const tent = await add(
      theo,
      "Two-person tent",
      "Camping",
      "Good",
      "Rain fly and six stakes in the side pocket. Please air it out before packing.",
    );
    const lamp = await add(
      maya,
      "Camp lantern",
      "Camping",
      "Well used",
      "USB rechargeable. The dimmer is a little stiff.",
    );
    await add(
      sam,
      "Socket set",
      "Hand tools",
      "Good",
      "Metric sockets, 8 to 19 mm, with a ratchet.",
    );
    await add(
      maya,
      "Pruning shears",
      "Garden",
      "Good",
      "Bypass blades for stems up to a finger wide.",
    );
    const mixer = await add(
      sam,
      "Stand mixer",
      "Kitchen",
      "Like new",
      "Comes with the steel bowl, whisk and dough hook.",
    );
    await add(
      theo,
      "Orbital sander",
      "Power tools",
      "Good",
      "Takes 5-inch hook and loop discs. Bring your own grit.",
    );
    await add(
      theo,
      "Garden fork",
      "Garden",
      "Well used",
      "Long ash handle. Great for turning compost.",
    );
    const drill = await add(
      maya,
      "Cordless drill",
      "Power tools",
      "Good",
      "Two batteries and a bit set in the case. Please return it charged.",
    );
    const today = day();
    async function example(
      tool: Id<"tools">,
      borrower: Id<"members">,
      lender: Id<"members">,
      from: number,
      to: number,
      status: "requested" | "approved",
    ) {
      const { name, category } = (await ctx.db.get("tools", tool))!;
      const id = await ctx.db.insert("loans", {
        tool,
        name,
        category,
        borrower,
        lender,
        start: offset(today, from),
        end: offset(today, to),
        changed: Date.now(),
        status,
      });
      await transition(
        ctx,
        (await ctx.db.get("loans", id))!,
        status,
        status === "requested" ? borrower : lender,
      );
    }
    await example(lamp, sam, maya, -1, 1, "approved");
    await example(mixer, maya, sam, 3, 4, "approved");
    await example(tent, maya, theo, -4, -2, "approved");
    await example(drill, theo, maya, 1, 2, "requested");
  },
});
