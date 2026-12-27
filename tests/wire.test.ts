import { randomBytes, createHmac } from "node:crypto";
import { expect, test } from "vitest";
import { sign, verify } from "../lib/wire";

const secret = randomBytes(32).toString("hex");
const path = "/automation/receipt";
const payload = JSON.stringify({ example: "teapot 🫖" });
const now = Date.UTC(2026, 3, 6);

test("the Web Crypto signer agrees with Node on exact UTF-8 bytes", async () => {
  const headers = new Headers(await sign(secret, path, payload, now));
  expect(headers.get("x-loop-signature")).toBe(
    createHmac("sha256", secret)
      .update(["v1", "POST", path, now / 1000, payload].join("\n"))
      .digest("hex"),
  );
  expect(await verify(secret, path, payload, headers, now)).toBe(true);
  expect(await verify(secret, path, payload + " ", headers, now)).toBe(false);
  expect(
    await verify(secret, "/automation/overdue", payload, headers, now),
  ).toBe(false);
  expect(await verify(secret, path, payload, headers, now + 301000)).toBe(
    false,
  );
  expect(await verify(secret, path, payload, headers, now - 301000)).toBe(
    false,
  );
  expect(await verify(secret, path, payload, new Headers(), now)).toBe(false);
  expect(
    await verify(
      secret,
      path,
      payload,
      new Headers({
        "x-loop-time": String(now / 1000),
        "x-loop-signature": "broken",
      }),
      now,
    ),
  ).toBe(false);
});
