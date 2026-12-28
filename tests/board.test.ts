import { expect, test, vi } from "vitest";
import { api, internal } from "../convex/_generated/api";
import { invalidRange, offset, overlaps } from "../lib/board";
import { fixture, input, page, dates } from "./fixture";

test("public cards expose exactly name and category and hide checked-out tools", async () => {
  const { t, approved } = await fixture();
  expect((await t.query(api.tools.available, page)).page).toStrictEqual([
    { name: input.name, category: input.category },
  ]);
  await approved();
  expect((await t.query(api.tools.available, page)).page).toEqual([]);
});

test("an upcoming booking is available today without public dates or owner", async () => {
  vi.setSystemTime(new Date("2028-02-28"));
  const { t, approved } = await fixture();
  await approved();
  expect((await t.query(api.tools.available, page)).page).toEqual([
    { name: input.name, category: input.category },
  ]);
});

test("anonymous users cannot write listings, borrow or inspect member data", async () => {
  const { t, tool } = await fixture();
  await expect(t.mutation(api.tools.create, input)).rejects.toThrow(/Sign in/);
  await expect(
    t.mutation(api.loans.request, { tool, ...dates }),
  ).rejects.toThrow(/Sign in/);
  await expect(
    t.query(api.tools.list, { mine: false, ...page }),
  ).rejects.toThrow(/Sign in/);
  await expect(
    t.query(api.loans.list, { view: "incoming", ...page }),
  ).rejects.toThrow(/Sign in/);
});

test("the owner can edit, another user and the administrator cannot", async () => {
  const { owner, admin, other, tool } = await fixture();
  const edit = { ...input, id: tool, name: "Hoe" };
  for (const who of [admin, other])
    await expect(who.mutation(api.tools.edit, edit)).rejects.toThrow(
      /Only the lender/,
    );
  await expect(other.mutation(api.tools.remove, { id: tool })).rejects.toThrow(
    /cannot remove/,
  );
  await owner.mutation(api.tools.edit, edit);
  const mine = await owner.query(api.tools.list, { mine: true, ...page });
  expect(mine.page[0].name).toBe("Hoe");
  expect(
    (await other.query(api.tools.list, { mine: true, ...page })).page,
  ).toEqual([]);
});

test("reject empty input, overlong text and an owner field supplied by the caller", async () => {
  const { owner, tool } = await fixture();
  await expect(
    owner.mutation(api.tools.create, { ...input, name: "   " }),
  ).rejects.toThrow(/tool name/);
  await expect(
    owner.mutation(api.tools.edit, {
      ...input,
      id: tool,
      description: "X".repeat(241),
    }),
  ).rejects.toThrow(/240/);
  const forged = { ...input, owner: "admin" };
  await expect(owner.mutation(api.tools.create, forged)).rejects.toThrow();
});

test("admin trust applies to the lender and is audited, members cannot self-promote", async () => {
  const { t, owner, admin, tool } = await fixture();
  await owner.mutation(api.tools.create, { ...input, name: "Rake" });
  await expect(
    owner.mutation(api.tools.trust, { id: tool, trusted: true }),
  ).rejects.toThrow(/administrator/);
  await expect(owner.query(api.delivery.health, {})).rejects.toThrow(
    /administrator/,
  );
  await admin.mutation(api.tools.trust, { id: tool, trusted: true });
  const all = await admin.query(api.tools.list, { mine: false, ...page });
  expect(all.page.map((row) => row.trusted)).toEqual([true, true]);
  const log = (await admin.query(api.audit.list, page)).page;
  expect(log[0]).toMatchObject({
    action: "trusted",
    actor: "admin",
    member: "owner",
  });
  expect((await owner.query(api.tools.me, {})).role).toBe("user");
});

test("only participants see their requests and only admins can list all loans", async () => {
  const { admin, borrower, owner, other, request } = await fixture();
  await request();
  expect(
    (await borrower.query(api.loans.list, { view: "borrowing", ...page })).page,
  ).toHaveLength(1);
  expect(
    (await owner.query(api.loans.list, { view: "incoming", ...page })).page,
  ).toHaveLength(1);
  for (const view of ["incoming", "borrowing"] as const)
    expect((await other.query(api.loans.list, { view, ...page })).page).toEqual(
      [],
    );
  await expect(
    borrower.query(api.loans.list, { view: "all", ...page }),
  ).rejects.toThrow(/administrator/);
  expect(
    (await admin.query(api.loans.list, { view: "all", ...page })).page,
  ).toHaveLength(1);
});

test("the borrower can withdraw, only the owner can approve or decline, terminals stay terminal", async () => {
  const { admin, owner, borrower, other, request } = await fixture();
  const id = await request();
  for (const actor of [borrower, other, admin])
    for (const action of ["approved", "declined", "returned"] as const)
      await expect(
        actor.mutation(api.loans.act, { id, action }),
      ).rejects.toThrow(/cannot act/);
  await expect(
    owner.mutation(api.loans.act, { id, action: "withdrawn" }),
  ).rejects.toThrow(/cannot act/);
  await borrower.mutation(api.loans.act, { id, action: "withdrawn" });
  await expect(
    owner.mutation(api.loans.act, { id, action: "approved" }),
  ).rejects.toThrow(/changed/);
  const next = await request();
  await owner.mutation(api.loans.act, { id: next, action: "declined" });
  await expect(
    owner.mutation(api.loans.act, { id: next, action: "returned" }),
  ).rejects.toThrow(/changed/);
});

test("cannot borrow your own tool, request overlapping dates twice or use an impossible date", async () => {
  const { owner, borrower, tool, request } = await fixture();
  await expect(
    owner.mutation(api.loans.request, { tool, ...dates }),
  ).rejects.toThrow(/own/);
  await expect(
    borrower.mutation(api.loans.request, {
      tool,
      start: "2028-02-30",
      end: dates.end,
    }),
  ).rejects.toThrow(/real dates/);
  await request();
  await expect(request()).rejects.toThrow(/already requested/);
});

test("inclusive endpoints conflict, adjacent days are independent, approval closes only contenders", async () => {
  const { owner, other, tool, request } = await fixture();
  const first = await request();
  const contested = await other.mutation(api.loans.request, {
    tool,
    start: dates.end,
    end: dates.end,
  });
  const tomorrow = offset(dates.end, 1);
  const next = await other.mutation(api.loans.request, {
    tool,
    start: tomorrow,
    end: tomorrow,
  });
  await owner.mutation(api.loans.act, { id: first, action: "approved" });
  await expect(
    owner.mutation(api.loans.act, { id: contested, action: "approved" }),
  ).rejects.toThrow(/changed/);
  await expect(
    other.mutation(api.loans.request, { tool, ...dates }),
  ).rejects.toThrow(/booked/);
  await owner.mutation(api.loans.act, { id: next, action: "approved" });
  const loans = (
    await owner.query(api.loans.list, { view: "incoming", ...page })
  ).page;
  expect(loans.find((l) => l.id === contested)?.status).toBe("declined");
  expect(loans.filter((l) => l.status === "approved")).toHaveLength(2);
});

test("removal closes pending requests and preserves approved loans for return", async () => {
  const { owner, other, admin, tool, approved, borrower } = await fixture();
  const id = await approved();
  await other.mutation(api.loans.request, {
    tool,
    start: "2028-03-05",
    end: "2028-03-06",
  });
  await admin.mutation(api.tools.remove, { id: tool });
  expect(
    (await owner.query(api.tools.list, { mine: true, ...page })).page,
  ).toHaveLength(0);
  expect(
    (await other.query(api.loans.list, { view: "borrowing", ...page })).page[0]
      .status,
  ).toBe("declined");
  await expect(
    borrower.mutation(api.loans.act, { id, action: "returned" }),
  ).rejects.toThrow(/cannot act/);
  await owner.mutation(api.loans.act, { id, action: "returned" });
  await expect(
    owner.mutation(api.loans.act, { id, action: "returned" }),
  ).rejects.toThrow(/changed/);
  await expect(
    other.mutation(api.loans.request, { tool, ...dates }),
  ).rejects.toThrow(/no longer/);
});

test("an unreturned overdue loan blocks even a future booking", async () => {
  const { owner, other, tool, overdue } = await fixture();
  const { loan } = await overdue();
  const args = { tool, start: "2028-03-03", end: "2028-03-05" };
  await expect(other.mutation(api.loans.request, args)).rejects.toThrow(
    /overdue/,
  );
  await owner.mutation(api.loans.act, { id: loan, action: "returned" });
  await other.mutation(api.loans.request, args);
});

test("dates round-trip in UTC, same-day and 30-day requests count both endpoints", () => {
  const start = dates.start;
  expect(invalidRange({ start, end: start }, start)).toBeUndefined();
  expect(
    invalidRange({ start, end: offset(start, 29) }, start),
  ).toBeUndefined();
  expect(invalidRange({ start, end: offset(start, 30) }, start)).toMatch(/30/);
  expect(invalidRange({ start, end: "2028-02-27" }, start)).toMatch(/after/);
  expect(invalidRange(dates, dates.end)).toMatch(/today/);
  expect(
    invalidRange({ start: "2029-02-29", end: "2029-03-01" }, start),
  ).toMatch(/real dates/);
  expect(overlaps(dates, { start: dates.end, end: dates.end })).toBe(true);
});

test("a role comes from the operator, never from a request or a token claim", async () => {
  const { t, other, owner, tool } = await fixture();
  await expect(other.query(api.audit.list, page)).rejects.toThrow(
    /administrator/,
  );
  // Same subject at another issuer is another person.
  const impostor = t.withIdentity({
    subject: "admin",
    issuer: "https://elsewhere.invalid",
    role: "admin",
  });
  await expect(impostor.query(api.audit.list, page)).rejects.toThrow(
    /administrator/,
  );
  await expect(
    impostor.mutation(api.tools.remove, { id: tool }),
  ).rejects.toThrow(/cannot remove/);
  // Taking the role away works on the very next call, on the same token.
  await t.mutation(internal.members.setRole, { user: "other", role: "admin" });
  await other.query(api.audit.list, page);
  await t.mutation(internal.members.setRole, { user: "other", role: "user" });
  await expect(other.query(api.audit.list, page)).rejects.toThrow(
    /administrator/,
  );
  expect((await owner.query(api.tools.me, {})).role).toBe("user");
});

test("one borrower cannot fill the queue of a tool", async () => {
  const { borrower, other, tool, owner } = await fixture();
  const on = (n: number) => {
    const start = offset(dates.start, 10 + n);
    return { tool, start, end: start };
  };
  for (let n = 0; n < 3; n++) await borrower.mutation(api.loans.request, on(n));
  await expect(borrower.mutation(api.loans.request, on(3))).rejects.toThrow(
    /three open requests/,
  );
  await other.mutation(api.loans.request, on(3));
  expect((await owner.query(api.tools.me, {})).waiting).toBe(4);
});

test("a member can list 100 tools and no more", async () => {
  const { owner } = await fixture();
  for (let n = 1; n < 100; n++)
    await owner.mutation(api.tools.create, { ...input, name: "Tool " + n });
  await expect(owner.mutation(api.tools.create, input)).rejects.toThrow(/100/);
});

test("either side can cancel an approved loan until it starts, and the other side hears of it", async () => {
  const { t, owner, borrower, other, admin, tool } = await fixture();
  const start = offset(dates.start, 5);
  for (const actor of [owner, borrower]) {
    const id = await borrower.mutation(api.loans.request, {
      tool,
      start,
      end: start,
    });
    await expect(
      owner.mutation(api.loans.act, { id, action: "cancelled" }),
    ).rejects.toThrow(/changed/);
    await owner.mutation(api.loans.act, { id, action: "approved" });
    for (const stranger of [other, admin])
      await expect(
        stranger.mutation(api.loans.act, { id, action: "cancelled" }),
      ).rejects.toThrow(/cannot act/);
    await actor.mutation(api.loans.act, { id, action: "cancelled" });
    const told = await t.run(async (ctx) => {
      const event = await ctx.db.query("events").order("desc").first();
      return (await ctx.db.get("members", event!.recipient))!.alias;
    });
    expect(told).toBe(actor === owner ? "borrower" : "owner");
  }
  // The day it starts it is a loan, and only a return ends it.
  const id = await borrower.mutation(api.loans.request, {
    tool,
    start,
    end: start,
  });
  await owner.mutation(api.loans.act, { id, action: "approved" });
  vi.setSystemTime(new Date(start + "T00:00:01Z"));
  await expect(
    borrower.mutation(api.loans.act, { id, action: "cancelled" }),
  ).rejects.toThrow(/has started/);
});

test("a lender who deletes a tool: what is out stays out, what lies ahead is called off", async () => {
  const { owner, borrower, other, tool, approved, post } = await fixture();
  const out = await approved();
  const start = offset(dates.end, 5);
  const ahead = await other.mutation(api.loans.request, {
    tool,
    start,
    end: start,
  });
  await owner.mutation(api.loans.act, { id: ahead, action: "approved" });
  await owner.mutation(api.tools.remove, { id: tool });
  const status = async (who: typeof other) =>
    (await who.query(api.loans.list, { view: "borrowing", ...page })).page[0]
      .status;
  expect(await status(borrower)).toBe("approved");
  expect(await status(other)).toBe("cancelled");
  // Deleting the listing does not get the borrower out of the reminder.
  vi.setSystemTime(new Date("2028-03-02T09:00:00Z"));
  expect((await (await post("overdue", {})).json()).items).toEqual([
    { loan: out, day: "2028-03-02" },
  ]);
  await owner.mutation(api.loans.act, { id: out, action: "returned" });
});

test("a loan keeps the name it was agreed under, and the log says which fields changed", async () => {
  const { owner, borrower, admin, tool, approved } = await fixture();
  await approved();
  await owner.mutation(api.tools.edit, {
    ...input,
    id: tool,
    name: "Butter knife",
    category: "Kitchen",
  });
  const [loan] = (
    await borrower.query(api.loans.list, { view: "borrowing", ...page })
  ).page;
  expect(loan).toMatchObject({ name: input.name, category: input.category });
  const [line] = (await admin.query(api.audit.list, page)).page;
  expect(line).toMatchObject({
    action: "edited",
    fields: ["name", "category"],
  });
  expect(JSON.stringify(line)).not.toContain(input.name);
});

test("a request nobody answered closes by itself and frees its place", async () => {
  const { t, borrower, tool, request } = await fixture();
  await request();
  await t.mutation(internal.loans.expire, {});
  const status = async () =>
    (await borrower.query(api.loans.list, { view: "borrowing", ...page }))
      .page[0].status;
  expect(await status()).toBe("requested");
  vi.setSystemTime(new Date("2028-03-01T00:00:01Z"));
  await t.mutation(internal.loans.expire, {});
  await t.mutation(internal.loans.expire, {});
  expect(await status()).toBe("expired");
  expect(
    (await t.run((ctx) => ctx.db.query("events").collect())).filter(
      (e) => e.status === "expired",
    ),
  ).toHaveLength(1);
  await borrower.mutation(api.loans.request, {
    tool,
    start: "2028-03-01",
    end: "2028-03-01",
  });
});

test("text cannot hide control characters or flip its reading direction", async () => {
  const { owner } = await fixture();
  for (const name of ["Drill \u202Egnp.exe", "Drill\u0007", "Dr\u200Bill"])
    await expect(
      owner.mutation(api.tools.create, { ...input, name }),
    ).rejects.toThrow(/plain characters/);
  await owner.mutation(api.tools.create, {
    ...input,
    name: "Bohrmaschine für Löcher",
    description: "Two lines\nare fine.",
  });
});

test("the server decides the page size", async () => {
  const { t } = await fixture();
  const result = await t.query(api.tools.available, {
    paginationOpts: { numItems: 1e6, cursor: null },
  });
  expect(result.page).toHaveLength(1);
});

test("joining and renaming are logged, and a new name leaves old lines alone", async () => {
  const { t, admin } = await fixture();
  const renamed = t.withIdentity({
    subject: "owner",
    issuer: "https://example.invalid",
    givenName: "Sam",
  });
  await renamed.mutation(api.tools.create, { ...input, name: "Rake" });
  const log = (await admin.query(api.audit.list, page)).page;
  expect(log.map((l) => [l.actor, l.action, l.member ?? l.tool])).toEqual([
    ["Sam", "listed", "Rake"],
    ["owner", "renamed", "Sam"],
    ["owner", "listed", "Mattock"],
    ["owner", "joined", null],
    ["operator", "made admin", "Neighbor"],
  ]);
  expect(new Set(log.slice(0, 4).map((l) => l.codes[0])).size).toBe(1);
});
