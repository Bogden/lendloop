import { v } from "convex/values";
import { internal } from "./_generated/api";
import {
  internalAction,
  internalMutation,
  mutation,
  query,
} from "./_generated/server";
import { reject, adminParticipant, requireAdmin } from "./access";
import { record } from "./record";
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

// Sign a message for n8n and post it. Returns null, or what went wrong.
async function post(path: string, body: object): Promise<string | null> {
  try {
    const url = new URL(path, process.env.N8N_ORIGIN);
    // Plain http only to the n8n container on the private Compose network.
    if (url.protocol !== "https:" && url.origin !== "http://n8n:5678")
      return "Workflow address is not https";
    const payload = JSON.stringify(body);
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: {
        ...(await sign(process.env.EVENT_SECRET ?? "", path, payload)),
        "content-type": "application/json",
      },
      body: JSON.stringify({ payload }),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    return response.ok ? null : "Webhook answered " + response.status;
  } catch {
    return "Workflow unavailable";
  }
}

export const send = internalAction({
  args: eventArg,
  handler: async (ctx, { event }): Promise<void> => {
    const lease = await ctx.runMutation(internal.delivery.claim, { event });
    if (!lease) return;
    const issue = await post("/webhook/lendloop-events", {
      event,
      status: lease.status,
    });
    // Only the signed receipt marks an event as sent. A plain 200 does not.
    await ctx.runMutation(internal.delivery.unconfirmed, {
      event,
      attempt: lease.attempt,
      issue: issue ?? "No receipt",
    });
  },
});

// The daily check, on demand. It runs the same graph as the 09:00 schedule.
export const sweep = internalAction({
  args: {},
  handler: async (ctx): Promise<void> => {
    const issue = await post("/webhook/lendloop-sweep", {});
    if (!issue) return;
    // n8n cannot report its own absence, so this side writes the failed run.
    await ctx.runMutation(internal.receipts.recordRun, {
      run: "unreached-" + Date.now(),
      source: "overdue",
      result: "failed",
    });
    throw Error(issue);
  },
});

export const sweepNow = mutation({
  args: {},
  handler: async (ctx) => {
    const actor = await adminParticipant(ctx);
    await record(ctx, { actor, action: "asked for the daily check" });
    await ctx.scheduler.runAfter(0, internal.delivery.sweep, {});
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
    const actor = await adminParticipant(ctx);
    const item = await ctx.db.get("events", event);
    if (item?.state !== "failed")
      return reject("This event is not waiting for a manual retry.");
    await ctx.db.patch("events", event, {
      state: "queued",
      nextAt: Date.now(),
      attempts: 0,
      issue: undefined,
    });
    await record(ctx, {
      actor,
      action: "retried a notice",
      member: item.recipient,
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
      events: await Promise.all(
        pending.flat().map(async (e) => ({
          id: e._id,
          name: (await ctx.db.get("loans", e.loan))?.name ?? "a loan",
          state: e.state,
          attempts: e.attempts,
          issue: e.issue ?? null,
          status: e.status,
        })),
      ),
    };
  },
});
