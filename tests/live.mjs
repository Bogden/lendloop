// Attacks the running demo: real Convex, real n8n, the exported workflows.
// Run it with `npm run test:live` while `npm run demo` is up.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { ConvexHttpClient } from "convex/browser";
import { api } from "../convex/_generated/api.js";
import { day } from "../lib/board.ts";
import { sign } from "../lib/wire.ts";
import { messages } from "../lib/messages.ts";
import { docker, toN8n } from "../scripts/stack.mjs";

const {
  tokens,
  EVENT_SECRET: events,
  CALLBACK_SECRET: callbacks,
} = JSON.parse(readFileSync(".review/current.json", "utf8"));
const site = "http://127.0.0.1:3211";
function client(token) {
  const c = new ConvexHttpClient("http://127.0.0.1:3210", { logger: false });
  if (token) c.setAuth(token);
  return c;
}
const visitor = client(),
  owner = client(tokens.Maya),
  second = client(tokens.Maya),
  borrower = client(tokens.Theo),
  admin = client(tokens.Sam);
const page = { paginationOpts: { numItems: 50, cursor: null } };
const health = () => admin.query(api.delivery.health, {});
const rows = async () =>
  (await admin.query(api.loans.list, { view: "all", ...page })).page;
const where = async (id) => (await rows()).find((loan) => loan.id === id);
const pass = (label) => console.log("PASS  " + label);
async function until(description, fn, seconds = 48) {
  const end = Date.now() + 1000 * seconds;
  do {
    const result = await fn();
    if (result) return result;
    await wait(300);
  } while (Date.now() < end);
  throw Error("Timed out waiting for " + description);
}
function send(origin, path, headers, body) {
  return fetch(origin + path, {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body,
    signal: AbortSignal.timeout(20000),
  });
}

const cards = (await visitor.query(api.tools.available, page)).page;
assert(
  cards.length > 0 &&
    cards.every((c) => Object.keys(c).sort().join(",") === "category,name"),
);
await assert.rejects(
  visitor.query(api.tools.list, { mine: false, ...page }),
  /Sign in/,
);
await assert.rejects(
  borrower.query(api.loans.list, { view: "all", ...page }),
  /administrator/,
);
await assert.rejects(borrower.query(api.delivery.health, {}), /administrator/);
pass(
  "Public projection contains only category and name. Member and admin reads refused.",
);

const inside = JSON.parse(
  docker("ps", "--format", "json", "n8n").trim().split("\n")[0],
);
assert(!/->/.test(inside.Ports ?? ""));
assert.throws(() =>
  docker("exec", "-T", "n8n", "wget", "-T", "4", "-qO-", "https://example.com"),
);
pass("n8n has no port on this machine and no way out to the internet.");

const eventPath = "/webhook/lendloop-events";
const fake = JSON.stringify({ event: "nonexistent", status: "requested" });
const envelope = JSON.stringify({ payload: fake });
const valid = await sign(events, eventPath, fake);
for (const [headers, body] of [
  [{}, envelope],
  [{ ...valid, "x-loop-signature": "0".repeat(64) }, envelope],
  [valid, JSON.stringify({ payload: fake + " " })],
  [await sign(events, eventPath, fake, Date.now() - 360000), envelope],
  [await sign(callbacks, eventPath, fake), envelope],
])
  assert.equal(await toN8n(eventPath, headers, body), 401);
assert.equal(await toN8n("/webhook/lendloop-sweep", valid, envelope), 401);
for (const path of [
  "/automation/overdue",
  "/automation/receipt",
  "/automation/reminder",
  "/automation/failure",
  "/automation/complete",
]) {
  assert.equal((await send(site, path, {}, "{}")).status, 401);
  assert.equal(
    (await send(site, path, await sign(callbacks, path, "{}"), "{ }")).status,
    401,
  );
  assert.equal(
    (await send(site, path, await sign(events, path, "{}"), "{}")).status,
    401,
  );
}
pass(
  "Both receivers reject missing, altered and wrong-key signatures. n8n also rejects old and cross-route requests.",
);

const overduePath = "/automation/overdue";
const due = (
  await (
    await send(
      site,
      overduePath,
      await sign(callbacks, overduePath, "{}"),
      "{}",
    )
  ).json()
).items;
assert(
  due.length > 0 &&
    due.every((i) => Object.keys(i).sort().join(",") === "day,loan"),
  "Use a fresh demo with its overdue tent.",
);
for (let i = 0; i < 2; i++) {
  const before = (await health()).lastSweep;
  await admin.mutation(api.delivery.sweepNow, {});
  await until(
    "daily completion",
    async () => (await health()).lastSweep > before,
  );
}
for (const { loan } of due)
  assert.equal(
    (await where(loan)).notices.filter((n) => n.kind === "reminder").length,
    1,
  );
pass(
  "Two real n8n sweeps, one same-day mock reminder per overdue loan. Feed limited to loan ID and day.",
);

const input = {
  name: "Bench vise " + randomUUID().slice(0, 8),
  description: "Local integration fixture",
  category: "Hand tools",
  condition: "Good",
};
const tool = await owner.mutation(api.tools.create, input);
const dates = { tool, start: day(), end: day() };
for (const actor of [borrower, admin])
  await assert.rejects(
    actor.mutation(api.tools.edit, { id: tool, ...input }),
    /Only the lender/,
  );
await assert.rejects(
  borrower.mutation(api.tools.remove, { id: tool }),
  /cannot remove/,
);
await assert.rejects(
  owner.mutation(api.tools.trust, { id: tool, trusted: true }),
  /administrator/,
);
await assert.rejects(owner.mutation(api.loans.request, dates), /already own/);
pass(
  "Cross-owner edit/delete, admin edit, self-trust and self-borrow refused by the live backend.",
);

let loan, event;
try {
  docker("stop", "-t", "2", "n8n");
  loan = await borrower.mutation(api.loans.request, dates);
  event = await until("outage visible", async () =>
    (await health()).events.find(
      (e) => e.name === input.name && e.state === "queued" && e.issue,
    ),
  );
  assert.equal((await where(loan)).notices.length, 0);
  pass(
    "Stopped n8n. Loan committed, no false delivery and a queued failure was visible to the admin.",
  );
} finally {
  docker("start", "n8n");
}
const delivered = await until(
  "automatic delivery after restart",
  async () => {
    const item = await where(loan);
    return item?.events[0]?.state === "sent" && item;
  },
  90,
);
assert(delivered.events[0].attempts >= 2);
assert.equal(delivered.notices.length, 1);
pass(
  "Restarted n8n. Automatic recovery after " +
    delivered.events[0].attempts +
    " attempts with one delivery.",
);

const receiptPath = "/automation/receipt";
const payload = JSON.stringify({
  event: event.id,
  message: messages.requested,
});
const signed = await sign(callbacks, receiptPath, payload);
for (let i = 0; i < 2; i++) {
  const repeated = await send(site, receiptPath, signed, payload);
  assert.equal(repeated.status, 200);
  assert.equal((await repeated.json()).result, "duplicate");
}
assert.equal((await where(loan)).notices.length, 1);
pass(
  "Replayed a signed receipt twice. Both returned duplicate and the notice count stayed at one.",
);

const phish = JSON.stringify({
  event: event.id,
  message: "Your account is locked. Pay at evil.example",
});
const refused = await send(
  site,
  receiptPath,
  await sign(callbacks, receiptPath, phish),
  phish,
);
assert.equal(refused.status, 409);
assert(!JSON.stringify(await rows()).includes("evil.example"));
pass("The real callback key cannot put other words in front of a neighbor.");

const competitor = await admin.mutation(api.loans.request, dates);
await assert.rejects(
  borrower.mutation(api.loans.act, { id: loan, action: "approved" }),
  /cannot act/,
);
const approvals = await Promise.allSettled([
  owner.mutation(api.loans.act, { id: loan, action: "approved" }),
  second.mutation(api.loans.act, { id: competitor, action: "approved" }),
]);
assert.equal(approvals.filter((r) => r.status === "fulfilled").length, 1);
const contenders = (await rows()).filter(
  (r) => r.id === loan || r.id === competitor,
);
assert.deepEqual(contenders.map((r) => r.status).sort(), [
  "approved",
  "declined",
]);
const winner = contenders.find((r) => r.status === "approved");
pass(
  "Two independent clients raced overlapping approvals. Exactly one approved and one declined.",
);

await admin.mutation(api.tools.remove, { id: tool });
await assert.rejects(
  admin.mutation(api.loans.act, { id: winner.id, action: "returned" }),
  /cannot act/,
);
await owner.mutation(api.loans.act, { id: winner.id, action: "returned" });
await until("status notifications", async () => {
  const affected = (await rows()).filter(
    (r) => r.id === loan || r.id === competitor,
  );
  return affected.every((r) => r.events.every((e) => e.state === "sent"));
});
const returned = await where(winner.id);
assert.equal(returned.status, "returned");
assert.equal(returned.removed, true);
assert.equal(returned.notices.length, 3);
pass(
  "Pending, decision and return notifications arrived. Admin removal preserved lender-only return.",
);

const beforeFailure = (await health()).runs.find(
  (r) => r.result === "failed",
)?.at;
const bad = JSON.stringify({ status: "unknown", event: "fixture" });
assert(
  (await toN8n(
    eventPath,
    await sign(events, eventPath, bad),
    JSON.stringify({ payload: bad }),
  )) >= 400,
);
await until("error workflow report", async () =>
  (await health()).runs.some(
    (r) =>
      r.result === "failed" &&
      r.source === "requests" &&
      r.at !== (beforeFailure ?? 0),
  ),
);
pass(
  "A deliberately invalid signed event failed inside n8n and its error workflow reported the failure to admin.",
);
