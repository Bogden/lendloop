/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { afterEach, beforeEach, vi } from "vitest";
import { randomBytes } from "node:crypto";
import { api, internal } from "../convex/_generated/api";
import schema from "../convex/schema";
import { day } from "../lib/board";
import { reminder } from "../lib/messages";
import { sign } from "../lib/wire";

const modules = import.meta.glob("../convex/**/*.ts");
export const page = { paginationOpts: { numItems: 25, cursor: null } };
export const input = {
  name: "Mattock",
  category: "Garden" as const,
  condition: "Good" as const,
  description: "Solid ash handle.",
};
export const dates = { start: "2028-02-29", end: "2028-03-01" };
const callback = randomBytes(32).toString("hex");
const issuer = "https://example.invalid";

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2028-02-29T11:00:00Z"));
  vi.stubEnv("CLERK_JWT_ISSUER_DOMAIN", issuer);
  vi.stubEnv("CALLBACK_SECRET", callback);
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

export async function fixture() {
  const t = convexTest(schema, modules);
  const actor = (subject: string) =>
    t.withIdentity({
      subject,
      givenName: subject,
      issuer,
    });
  const owner = actor("owner"),
    borrower = actor("borrower"),
    other = actor("other"),
    admin = actor("admin");
  await t.mutation(internal.members.setRole, { user: "admin", role: "admin" });
  const tool = await owner.mutation(api.tools.create, input);
  const request = () =>
    borrower.mutation(api.loans.request, { tool, ...dates });
  async function post(
    route: string,
    body: object | string,
    options: { tamper?: boolean; path?: string; age?: number } = {},
  ) {
    const path = "/automation/" + route;
    const raw = typeof body === "string" ? body : JSON.stringify(body);
    const headers = await sign(
      callback,
      options.path ?? path,
      raw,
      Date.now() - (options.age ?? 0),
    );
    return t.fetch(path, {
      method: "POST",
      headers,
      body: raw + (options.tamper ? " " : ""),
    });
  }
  async function approved() {
    const id = await request();
    await owner.mutation(api.loans.act, { id, action: "approved" });
    return id;
  }
  async function overdue() {
    const loan = await approved();
    vi.setSystemTime(new Date("2028-03-02T00:01:00Z"));
    return { loan, day: day(), message: reminder };
  }
  return {
    t,
    owner,
    borrower,
    other,
    admin,
    tool,
    request,
    post,
    approved,
    overdue,
  };
}
