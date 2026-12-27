import { expect, test, vi } from "vitest";
import { api } from "../convex/_generated/api";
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
  expect(
    await t.run(
      async (ctx) =>
        (await ctx.db.query("audit").order("desc").first())?.action,
    ),
  ).toBe("trusted");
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
