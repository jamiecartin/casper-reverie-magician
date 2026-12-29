import { expect, test, type Page } from "@playwright/test";

const CONSOLE = process.env.CONSOLE_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:4000";

async function signIn(page: Page, email = "lead@example.com", password = process.env.SEED_DEMO_PASSWORD ?? "demo-password-123") {
  await page.goto(`${CONSOLE}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test("a wrong password is refused, and pages need a sign-in", async ({ page }) => {
  await signIn(page, "lead@example.com", "not-the-password");
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await page.goto(`${CONSOLE}/cases`);
  await expect(page).toHaveURL(/\/login/);
});

test("a customer chats on a website and an agent answers in the console", async ({ page, browser }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Cases" })).toBeVisible();

  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(`${API}/widget/demo`);
  await visitor.getByRole("button", { name: /^Chat with/ }).click();
  await visitor.getByLabel("Your name").fill("Maria Lopez");
  await visitor.getByLabel("Email").fill("maria.lopez@example.net");
  await visitor.getByLabel("How can we help?").fill("My router is completely down");
  await visitor.getByRole("button", { name: "Start chat" }).click();

  const chat = visitor.getByRole("dialog");
  await expect(chat.getByText("Could you tell me what you've already tried?")).toBeVisible();
  await chat.getByPlaceholder("Type a message").fill("I restarted it and it's still down");
  await chat.getByRole("button", { name: "Send" }).click();
  await expect(chat.getByText("Connecting you with a member of our team")).toBeVisible();

  const number = (await chat.innerText()).match(/CS-\d{4}-\d{6}/)![0];
  await page.goto(`${CONSOLE}/inbox`);
  await page.getByRole("link").filter({ hasText: number }).click();
  await expect(page.getByRole("heading", { name: "My router is completely down" })).toBeVisible();
  await expect(page.getByText("Assistant handed off to a person")).toBeVisible();
  await page.getByLabel("Reply to Maria Lopez").fill("Hi Maria, I'm checking your line now.");
  await page.getByLabel("Reply to Maria Lopez").press("Enter");

  await expect(chat.getByText("Hi Maria, I'm checking your line now.")).toBeVisible();
  await expect(chat.getByText(/^Chatting with Lee/)).toBeVisible();

  // The chat is still there after the customer reloads the page.
  await visitor.reload();
  await visitor.getByRole("button", { name: /^Chat with/ }).click();
  await expect(visitor.getByRole("dialog").getByText("Hi Maria, I'm checking your line now.")).toBeVisible();
});

test("the console fits a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, "admin@example.com");
  for (const screen of ["Cases", "Live chat", "Contacts", "Team", "Settings"]) {
    await page.getByRole("banner").getByRole("link", { name: new RegExp(`^${screen}`) }).click();
    await expect(page.getByRole("heading", { level: 1, name: screen })).toBeVisible();
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(extra, `${screen} scrolls sideways`).toBeLessThanOrEqual(0);
  }
});
