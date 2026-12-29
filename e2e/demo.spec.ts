import { expect, test } from "@playwright/test";

const DEMO = new URL("../apps/demo/dist/index.html", import.meta.url).href;

test("the demo runs from one file and follows a chat from start to reply", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => r.url().startsWith("http") && requests.push(r.url()));
  await page.goto(DEMO);

  const chat = page.getByRole("dialog");
  await chat.getByRole("button", { name: "Start chat" }).click();
  await expect(page.getByText("Not counting: the assistant is helping")).toBeVisible();
  await expect(chat.getByText("what you've already tried?")).toBeVisible();
  await chat.getByPlaceholder("Type a message").fill("It's still down");
  await chat.getByRole("button", { name: "Send" }).click();

  await expect(page.getByRole("row", { name: /Lee Lead Chosen/ })).toBeVisible();
  await expect(page.getByText("Due in 15 min")).toBeVisible();
  await page.getByLabel("Reply as Lee").fill("I'm on it.");
  await page.locator("main").getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText("I'm on it.")).toBeVisible();
  expect(requests, "nothing leaves the browser").toEqual([]);
});

test("the demo fits a phone, where the chat stays closed until it's opened", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 });
  await page.goto(DEMO);
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.getByRole("button", { name: /^Chat with/ }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Start chat" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
