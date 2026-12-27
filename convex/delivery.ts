import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { reject, requireAdmin } from "./access";
import { sign } from "../lib/wire";

const eventArg = { event: v.id("events") };
const backoff = [3000, 10000, 30000, 120000];
const maxAttempts = backoff.length + 1;

export const claim = internalMutation({
  args: eventArg,
  handler: async (ctx, { event }) => {
    const item = await ctx.db.get("events", event);
    if (
      !item ||
      item.state === "sent" ||
      item.state === "failed" ||
      item.nextAt > Date.now()
    )
      return null;
    if (item.attempts >= maxAttempts) {
      await ctx.db.patch("events", event, {
        state: "failed",
        issue: "Delivery timed out",
      });
      return null;
    }
    const attempt = item.attempts + 1;
    await ctx.db.patch("events", event, {
      state: "sending",
      attempts: attempt,
      nextAt: Date.now() + 60_000,
    });
    return { attempt, status: item.status };
  },
});

export const unconfirmed = internalMutation({
  args: { ...eventArg, attempt: v.number(), issue: v.string() },
  handler: async (ctx, { event, attempt, issue }) => {
    const item = await ctx.db.get("events", event);
    // An acknowledgement may have committed even if the HTTP response was lost.
    if (!item || item.state !== "sending" || item.attempts !== attempt) return;
    const delay = backoff[attempt - 1];
    if (!delay) {
      await ctx.db.patch("events", event, { state: "failed", issue });
      return;
    }
    await ctx.db.patch("events", event, {
      state: "queued",
      issue,
      nextAt: Date.now() + delay,
    });
    await ctx.scheduler.runAfter(delay, internal.delivery.send, { event });
  },
});

export const send = internalAction({
  args: eventArg,
  handler: async (ctx, { event }): Promise<void> => {
    const lease = await ctx.runMutation(internal.delivery.claim, { event });
    if (!lease) return;
    let issue = "No receipt";
    try {
      const path = "/webhook/lendloop-events";
      const payload = JSON.stringify({ event, status: lease.status });
      const headers = await sign(process.env.EVENT_SECRET ?? "", path, payload);
      const url = new URL(path, process.env.N8N_ORIGIN);
      if (url.protocol !== "https:" && url.hostname !== "127.0.0.1")
        throw Error("Invalid workflow URL");
      const response = await fetch(url.toString(), {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ payload }),
        redirect: "error",
        signal: AbortSignal.timeout(20_000),
      });
      if (!response.ok) issue = "Webhook HTTP " + response.status;
    } catch {
      issue = "Workflow unavailable";
    }
    // Only an authenticated receipt marks this sent. A bare 200 is insufficient.
    await ctx.runMutation(internal.delivery.unconfirmed, {
      event,
      attempt: lease.attempt,
      issue,
    });
  },
});

export const rescue = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const state of ["sending", "queued"] as const) {
      const due = await ctx.db
        .query("events")
        .withIndex("by_next", (q) =>
          q.eq("state", state).lte("nextAt", Date.now()),
        )
        .take(50);
      for (const item of due)
        await ctx.scheduler.runAfter(0, internal.delivery.send, {
          event: item._id,
        });
    }
  },
});

export const retry = mutation({
  args: eventArg,
  handler: async (ctx, { event }) => {
    await requireAdmin(ctx);
    const item = await ctx.db.get("events", event);
    if (item?.state !== "failed")
      reject("This event is not waiting for a manual retry.");
    await ctx.db.patch("events", event, {
      state: "queued",
      nextAt: Date.now(),
      attempts: 0,
      issue: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.delivery.send, { event });
  },
});

export const health = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const pending = await Promise.all(
      (["failed", "queued", "sending"] as const).map((state) =>
        ctx.db
          .query("events")
          .withIndex("by_next", (q) => q.eq("state", state))
          .take(20),
      ),
    );
    const runs = await ctx.db.query("runs").order("desc").take(6);
    const latest = await ctx.db
      .query("runs")
      .withIndex("by_result", (q) => q.eq("result", "completed"))
      .order("desc")
      .first();
    return {
      lastSweep: latest?._creationTime ?? null,
      runs: runs.map((r) => ({
        result: r.result,
        source: r.source,
        at: r._creationTime,
      })),
      events: pending
        .flat()
        .map((e) => ({
          id: e._id,
          state: e.state,
          attempts: e.attempts,
          issue: e.issue ?? null,
          status: e.status,
        })),
    };
  },
});
