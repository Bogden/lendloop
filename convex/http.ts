import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { verify } from "../lib/wire";

const http = httpRouter();
const routes = [
  "receipt",
  "overdue",
  "reminder",
  "complete",
  "failure",
] as const;
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

for (const route of routes) {
  const path = "/automation/" + route;
  http.route({
    method: "POST",
    path,
    handler: httpAction(async (ctx, request) => {
      const tooLarge = json({ error: "too large" }, 413);
      if (Number(request.headers.get("content-length")) > 2048) return tooLarge;
      const raw = await request.text();
      if (raw.length > 2048) return tooLarge;
      const secret = process.env.CALLBACK_SECRET;
      if (!secret || secret.length < 32)
        return json({ error: "unavailable" }, 503);
      if (!(await verify(secret, path, raw, request.headers)))
        return json({ error: "unauthorized" }, 401);

      const invalid = json({ error: "invalid payload" }, 400);
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(raw);
      } catch {
        return invalid;
      }
      if (!data || typeof data !== "object" || Array.isArray(data))
        return invalid;
      const { event, message, loan, day, run, source } = data;
      const size = Object.keys(data).length;
      const api = internal.receipts;
      let result: string;
      if (route === "overdue" && size === 0)
        return json(await ctx.runQuery(api.overdue, {}));
      if (route === "complete" || route === "failure") {
        if (typeof run !== "string" || !/^[\w-]{1,80}$/.test(run))
          return invalid;
        if (
          route === "failure" &&
          size === 2 &&
          (source === "overdue" || source === "requests")
        )
          result = await ctx.runMutation(api.recordRun, {
            source,
            result: "failed",
            run,
          });
        else if (route === "complete" && size === 1)
          result = await ctx.runMutation(api.recordRun, {
            source: "overdue",
            result: "completed",
            run,
          });
        else return invalid;
      } else {
        if (
          typeof message !== "string" ||
          !message.trim() ||
          message.length > 140
        )
          return invalid;
        if (route === "receipt" && size === 2 && typeof event === "string")
          result = await ctx.runMutation(api.acknowledge, { event, message });
        else if (
          route === "reminder" &&
          size === 3 &&
          typeof loan === "string" &&
          typeof day === "string"
        )
          result = await ctx.runMutation(api.remind, { loan, day, message });
        else return invalid;
      }
      return json(
        { result },
        result === "missing" ? 404 : result === "invalid" ? 409 : 200,
      );
    }),
  });
}
export default http;
