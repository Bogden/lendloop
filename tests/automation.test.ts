import { randomBytes } from "node:crypto";
import { expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { fixture, page } from "./fixture";

test("every endpoint rejects a missing, modified, stale or wrong-route signature", async () => {
  const { t, post } = await fixture();
  for (const route of [
    "overdue",
    "receipt",
    "reminder",
    "complete",
    "failure",
  ]) {
    expect(
      (await t.fetch("/automation/" + route, { method: "POST", body: "{}" }))
        .status,
    ).toBe(401);
    expect((await post(route, {}, { tamper: true })).status).toBe(401);
    expect((await post(route, {}, { age: 301000 })).status).toBe(401);
    expect((await post(route, {}, { path: "/another" })).status).toBe(401);
  }
});

test("valid authentication does not allow extra fields, arbitrary targets or malformed JSON", async () => {
  const { post } = await fixture();
  expect((await post("overdue", "{")).status).toBe(400);
  expect((await post("overdue", { borrower: "unnecessary" })).status).toBe(400);
  expect(
    (await post("receipt", { event: "bad", message: "sent" })).status,
  ).toBe(404);
  expect(
    (await post("reminder", { loan: "bad", message: "sent", day: 123 })).status,
  ).toBe(400);
  expect((await post("complete", { run: "x".repeat(3000) })).status).toBe(413);
});

test("an approval due today is absent from the overdue feed", async () => {
  const { approved, post } = await fixture();
  await approved();
  vi.setSystemTime(new Date("2028-03-01T23:59:59Z"));
  expect(await (await post("overdue", {})).json()).toEqual({ items: [] });
});

test("overdue feed has only an opaque ID and UTC day, retries log once a day", async () => {
  const { t, overdue, post, borrower, owner } = await fixture();
  const body = await overdue();
  expect(await (await post("overdue", {})).json()).toStrictEqual({
    items: [{ loan: body.loan, day: body.day }],
  });
  expect(await (await post("reminder", body)).json()).toEqual({
    result: "recorded",
  });
  expect(await (await post("reminder", body)).json()).toEqual({
    result: "duplicate",
  });
  expect(await t.run((ctx) => ctx.db.query("notices").collect())).toHaveLength(
    1,
  );
  const mine = (
    await borrower.query(api.loans.list, { view: "borrowing", ...page })
  ).page[0];
  const theirs = (
    await owner.query(api.loans.list, { view: "incoming", ...page })
  ).page[0];
  expect(mine.notices[0].message).toBe(body.message);
  expect(theirs.notices[0].message).toBeNull();
  vi.setSystemTime(new Date("2028-03-03T00:01:00Z"));
  expect(
    await (await post("reminder", { ...body, day: "2028-03-03" })).json(),
  ).toEqual({ result: "recorded" });
  expect(await t.run((ctx) => ctx.db.query("notices").collect())).toHaveLength(
    2,
  );
});

test("a stale day or return between read and write cannot create a reminder", async () => {
  const { t, overdue, post, owner } = await fixture();
  const body = await overdue();
  expect(
    await (await post("reminder", { ...body, day: "2028-03-03" })).json(),
  ).toEqual({ result: "skipped" });
  await owner.mutation(api.loans.act, { id: body.loan, action: "returned" });
  expect(await (await post("reminder", body)).json()).toEqual({
    result: "skipped",
  });
  expect(await t.run((ctx) => ctx.db.query("notices").collect())).toHaveLength(
    0,
  );
});

test("a duplicate receipt and a lost network response cannot double-log or regress a sent event", async () => {
  const { t, request, post, owner, borrower } = await fixture();
  await request();
  const item = await t.run((ctx) => ctx.db.query("events").unique());
  const event = item!._id;
  const body = { event, message: "Someone requested your tool." };
  expect((await post("receipt", body)).status).toBe(409);
  await t.mutation(internal.delivery.claim, { event });
  expect(await t.mutation(internal.delivery.claim, { event })).toBeNull();
  expect(await (await post("receipt", body)).json()).toEqual({
    result: "recorded",
  });
  await t.mutation(internal.delivery.unconfirmed, {
    event,
    attempt: 1,
    issue: "Timeout",
  });
  expect(await (await post("receipt", body)).json()).toEqual({
    result: "duplicate",
  });
  const row = (await owner.query(api.loans.list, { view: "incoming", ...page }))
    .page[0];
  expect(row.events[0].state).toBe("sent");
  expect(row.notices).toHaveLength(1);
  expect(row.notices[0].message).toBe(body.message);
  expect(
    (await borrower.query(api.loans.list, { view: "borrowing", ...page }))
      .page[0].notices[0].message,
  ).toBeNull();
});

test("a bare HTTP 200 never counts as a signed callback and sends no user fields", async () => {
  const { t, request } = await fixture();
  await request();
  const event = (await t.run((ctx) => ctx.db.query("events").unique()))!._id;
  vi.stubEnv("EVENT_SECRET", randomBytes(32).toString("hex"));
  vi.stubEnv("N8N_ORIGIN", "https://workflow.example.invalid");
  const fetch = vi.fn(
    async (_url: string, _options: RequestInit) => new Response("ok"),
  );
  vi.stubGlobal("fetch", fetch);
  await t.action(internal.delivery.send, { event });
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(
    JSON.parse(JSON.parse(String(fetch.mock.calls[0][1].body)).payload),
  ).toStrictEqual({ event, status: "requested" });
  const item = await t.run((ctx) => ctx.db.get("events", event));
  expect(item?.state).toBe("queued");
  expect(item?.issue).toBe("No receipt");
  expect(await t.run((ctx) => ctx.db.query("notices").collect())).toHaveLength(
    0,
  );
});

test("abandoned work can be reclaimed, retry exhaustion is visible, only admins can redrive", async () => {
  const { t, admin, other, request } = await fixture();
  await request();
  const event = (await t.run((ctx) => ctx.db.query("events").unique()))!._id;
  await t.mutation(internal.delivery.claim, { event });
  vi.setSystemTime(Date.now() + 61000);
  for (let attempt = 2; attempt <= 5; attempt++) {
    expect(
      (await t.mutation(internal.delivery.claim, { event }))?.attempt,
    ).toBe(attempt);
    await t.mutation(internal.delivery.unconfirmed, {
      event,
      attempt,
      issue: "Timeout",
    });
    vi.setSystemTime(Date.now() + 180000);
  }
  const health = await admin.query(api.delivery.health, {});
  expect(health.events[0]).toMatchObject({
    id: event,
    state: "failed",
    attempts: 5,
  });
  await expect(other.mutation(api.delivery.retry, { event })).rejects.toThrow(
    /administrator/,
  );
  await admin.mutation(api.delivery.retry, { event });
  expect((await t.run((ctx) => ctx.db.get("events", event)))?.state).toBe(
    "queued",
  );
});

test("error and heartbeat write-backs are idempotent and visible in admin health", async () => {
  const { t, post, admin } = await fixture();
  for (let i = 0; i < 2; i++) {
    expect(
      (await post("failure", { source: "overdue", run: "7" })).status,
    ).toBe(200);
    expect((await post("complete", { run: "8" })).status).toBe(200);
  }
  const result = await admin.query(api.delivery.health, {});
  expect(result.runs).toHaveLength(2);
  expect(result.lastSweep).toBeTruthy();
  expect(
    (await t.run((ctx) => ctx.db.query("runs").collect())).map((r) => r.result),
  ).toContain("failed");
});
