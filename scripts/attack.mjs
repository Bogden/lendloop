// npm run attack    forged, stale and repeated messages against the running demo
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { messages } from "../lib/messages.ts";
import { sign } from "../lib/wire.ts";
import { run, toN8n } from "./stack.mjs";

const { admin, EVENT_SECRET, CALLBACK_SECRET } = JSON.parse(
  readFileSync(".review/current.json", "utf8"),
);
const env = {
  CONVEX_SELF_HOSTED_URL: "http://127.0.0.1:3210",
  CONVEX_SELF_HOSTED_ADMIN_KEY: admin,
};
const table = async (name) =>
  JSON.parse(
    await run(
      resolve("node_modules/.bin/convex"),
      ["data", name, "--limit", "500", "--format", "json"],
      { env },
    ),
  );
const line = (what, answer) => console.log(what.padEnd(50) + answer);

const event = (await table("events")).find((e) => e.state === "sent");
if (!event)
  throw Error("No delivered notice yet. Wait until the demo says it is ready.");
const path = "/automation/receipt";
const body = (message) => JSON.stringify({ event: event._id, message });
const genuine = body(messages[event.status]);
async function toConvex(payload, headers) {
  const response = await fetch("http://127.0.0.1:3211" + path, {
    method: "POST",
    headers,
    body: payload,
  });
  const { result } = await response.json();
  return response.status + (result ? " " + result : "");
}

const hook = "/webhook/lendloop-events";
const envelope = JSON.stringify({ payload: "{}" });
const before = (await table("notices")).length;
line("n8n      no signature", await toN8n(hook, {}, envelope));
line(
  "n8n      signed with the wrong key",
  await toN8n(hook, await sign(CALLBACK_SECRET, hook, "{}"), envelope),
);
line("Convex   no signature", await toConvex(genuine, {}));
const good = await sign(CALLBACK_SECRET, path, genuine);
line(
  "Convex   one byte added after signing",
  await toConvex(genuine + " ", good),
);
line(
  "Convex   signed for another address",
  await toConvex(
    genuine,
    await sign(CALLBACK_SECRET, "/automation/overdue", genuine),
  ),
);
line(
  "Convex   signed six minutes ago",
  await toConvex(
    genuine,
    await sign(CALLBACK_SECRET, path, genuine, Date.now() - 360_000),
  ),
);
line(
  "Convex   signed with the wrong key",
  await toConvex(genuine, await sign(EVENT_SECRET, path, genuine)),
);
const phish = body("Your account is locked. Pay at evil.example");
line(
  "Convex   real key, words of its own",
  await toConvex(phish, await sign(CALLBACK_SECRET, path, phish)),
);
line("Convex   a genuine receipt, sent again", await toConvex(genuine, good));
line("Convex   and again", await toConvex(genuine, good));
line(
  "Notices stored before and after",
  before + ", " + (await table("notices")).length,
);
