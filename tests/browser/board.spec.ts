import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const row = (page: Page, name: string) =>
  page
    .locator(".rows>li")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
const tab = async (page: Page, name: string) => {
  // A tab may carry a count, as in "Incoming requests 2 waiting for you".
  await page.getByRole("link", { name: new RegExp("^" + name) }).click();
  await expect(
    page.getByRole("heading", { name, level: 1, exact: true }),
  ).toBeVisible();
};
const choose = async (page: Page, name: string) => {
  await page
    .getByRole("dialog")
    .getByRole("button", { name: new RegExp("^" + name) })
    .click();
  await expect(page.locator("header b")).toContainText(name);
};
const enter = async (page: Page, name: string) => {
  await page.goto("/");
  await button(page, "Sign in to lend or borrow").click();
  await choose(page, name);
};
const close = async (page: Page) => {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
};
function errorsOn(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().includes("CONVEX M("))
      errors.push(m.text().slice(0, 300));
  });
  return errors;
}

for (const device of ["desktop", "phone"] as const) {
  test.describe(device, () => {
    const mobile = device === "phone";
    test.use({
      isMobile: mobile,
      hasTouch: mobile,
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1440, height: 960 },
    });
    test("views, keyboard dismissal, accessibility and role switch", async ({
      page,
    }) => {
      const errors = errorsOn(page);
      async function snapshot(name: string, modal = false) {
        await page.evaluate(() => document.fonts.ready);
        if (!modal) await page.evaluate(() => scrollTo(0, 0));
        await page.mouse.move(1, 1);
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true);
        const { violations } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        expect
          .soft(
            violations.map((v) => [
              v.id,
              v.nodes.map((n) => n.target).slice(0, 4),
            ]),
            name + " accessibility",
          )
          .toEqual([]);
        if (process.env.PROOF_DIR) {
          await page.screenshot({
            path: join(process.env.PROOF_DIR, device, name + ".png"),
            fullPage: !modal,
            animations: "disabled",
          });
        }
        console.log(
          device + " · " + name + " · " + violations.length + " axe violations",
        );
      }

      await page.goto("/");
      await expect(page.getByText("Cordless drill")).toBeVisible();
      await expect(page.getByText("Maya", { exact: true })).toHaveCount(0);
      await expect(page.getByText("Two-person tent")).toHaveCount(0);
      await snapshot("01-public");
      await button(page, "Sign in to lend or borrow").click();
      await snapshot("02-review-sign-in", true);
      await choose(page, "Maya");
      await expect(row(page, "Cordless drill")).toBeVisible();
      await expect(page.getByRole("link", { name: "All loans" })).toHaveCount(
        0,
      );
      await snapshot("03-all-tools");
      const filter = page.getByLabel("Filter by category");
      await filter.selectOption("Garden");
      await expect(row(page, "Garden fork")).toBeVisible();
      await expect(row(page, "Cordless drill")).toHaveCount(0);
      await snapshot("04-garden");
      await filter.selectOption("Other");
      await expect(page.getByText(/No tools in this category/)).toBeVisible();
      await snapshot("05-empty-filter");
      await button(page, "Clear filter").click();
      await row(page, "Garden fork")
        .getByRole("button", { name: "Request" })
        .click();
      await snapshot("06-request", true);
      await close(page);
      await tab(page, "My listings");
      await expect(row(page, "Cordless drill")).toBeVisible();
      await snapshot("07-my-listings");
      await button(page, "List a tool").click();
      await snapshot("08-list-a-tool", true);
      await close(page);
      await row(page, "Cordless drill")
        .getByRole("button", { name: "Edit" })
        .click();
      await snapshot("09-edit", true);
      await close(page);
      await button(page, "Remove Cordless drill").click();
      await snapshot("10-remove", true);
      await close(page);
      await tab(page, "My requests");
      await expect(
        row(page, "Two-person tent").getByText("Overdue", { exact: true }),
      ).toBeVisible();
      await snapshot("11-my-requests");
      await row(page, "Two-person tent").locator("summary").click();
      await expect(page.getByText(/Your loan is overdue/)).toBeVisible();
      await snapshot("12-loan-activity");
      await tab(page, "Incoming requests");
      await expect(
        row(page, "Cordless drill").getByRole("button", { name: "Approve" }),
      ).toBeVisible();
      await snapshot("13-incoming");
      await button(page, "Switch").click();
      await choose(page, "Sam");
      await tab(page, "All tools");
      await expect(
        row(page, "Garden fork").getByRole("button", {
          name: "Manage trust for Theo",
        }),
      ).toBeVisible();
      await snapshot("14-admin-tools");
      await row(page, "Garden fork")
        .getByRole("button", { name: "Manage trust for Theo" })
        .click();
      await snapshot("15-trust", true);
      await close(page);
      await tab(page, "All loans");
      await expect(page.getByText(/Daily check completed/)).toBeVisible();
      await expect(row(page, "Cordless drill")).toBeVisible();
      await snapshot("16-all-loans");
      await tab(page, "Audit log");
      await expect(page.locator(".audit li").first()).toBeVisible();
      await snapshot("17-audit-log");
      await button(page, "Switch").click();
      await choose(page, "Theo");
      await expect(page.getByRole("link", { name: "All loans" })).toHaveCount(
        0,
      );
      await expect(page.getByRole("link", { name: "Audit log" })).toHaveCount(
        0,
      );
      await expect(page.getByText("Automation activity")).toHaveCount(0);
      await button(page, "Switch").click();
      await button(page, "Sign out").click();
      await expect(
        page.getByRole("heading", { name: "Available today" }),
      ).toBeVisible();
      expect(errors).toEqual([]);
    });
  });
}

test("two neighbors complete a live loan, including edit, withdrawal, decline, approval and return", async ({
  page,
  context,
}) => {
  const guest = await context.newPage();
  const errors = [errorsOn(page), errorsOn(guest)];
  const name = "Socket wrench " + randomUUID().slice(0, 6);
  const title = name + " kit";
  await enter(page, "Maya");
  await button(page, "List a tool").click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page
    .getByRole("combobox", { name: "Category", exact: true })
    .selectOption("Hand tools");
  await page
    .getByRole("combobox", { name: "Condition", exact: true })
    .selectOption("Good");
  await page.getByLabel("Short description").fill("Metric with a steel case.");
  await button(page, "List tool").click();
  await row(page, name).getByRole("button", { name: "Edit" }).click();
  await page.getByLabel("Name", { exact: true }).fill(title);
  await button(page, "Save changes").click();
  await expect(row(page, title)).toBeVisible();
  await enter(guest, "Theo");
  const lend = row(page, title);
  const borrow = row(guest, title);
  async function request() {
    await tab(guest, "All tools");
    await borrow.getByRole("button", { name: "Request" }).click();
    await button(guest, "Send request").click();
    await expect(guest.getByRole("dialog")).toHaveCount(0);
    await tab(guest, "My requests");
    await expect(borrow.first()).toContainText("Pending");
  }
  await request();
  await borrow.first().getByRole("button", { name: "Withdraw" }).click();
  await expect(borrow.first()).toContainText("Withdrawn");
  await request();
  await tab(page, "Incoming requests");
  await lend.first().getByRole("button", { name: "Decline" }).click();
  await expect(borrow.first()).toContainText("Declined");
  await request();
  await lend.first().getByRole("button", { name: "Approve" }).click();
  await expect(borrow.first()).toContainText("Approved");
  await expect(borrow.first().locator("summary")).toContainText(
    "Notification logged",
  );
  await lend.first().getByRole("button", { name: "Mark returned" }).click();
  await expect(borrow.first()).toContainText("Returned");
  await tab(page, "My listings");
  await button(page, "Remove " + title).click();
  await button(page, "Remove listing").click();
  await expect(lend).toHaveCount(0);
  await tab(guest, "All tools");
  await expect(borrow).toHaveCount(0);
  expect(errors.flat()).toEqual([]);
});

test("320px layout tolerates maximum-length unbroken names", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await enter(page, "Theo");
  const name = "A".repeat(60);
  await button(page, "List a tool").click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page
    .getByRole("combobox", { name: "Category", exact: true })
    .selectOption("Power tools");
  await page
    .getByRole("combobox", { name: "Condition", exact: true })
    .selectOption("Good");
  await page.getByLabel("Short description").fill("x".repeat(240));
  await button(page, "List tool").click();
  await expect(row(page, name)).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await button(page, "Remove " + name).click();
  await button(page, "Remove listing").click();
  await expect(row(page, name)).toHaveCount(0);
});
