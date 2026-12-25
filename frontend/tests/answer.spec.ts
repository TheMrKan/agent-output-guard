import { expect, test, type Page } from "@playwright/test";

// Only the API is replaced. React, the composer and history use the production build.
async function enterChat(page: Page, content: string) {
  const requests: string[] = [];
  const session = { id: "demo-042", source: "web", created_at: "2026-12-19T09:00:00Z" };
  const reply = { role: "assistant", content };
  const history: { role: string; content: string }[] = [];
  await page.context().route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== "http://127.0.0.1:4178") {
      requests.push(request.url());
      return route.fulfill({ contentType: "text/plain", body: "Test destination" });
    }
    if (url.pathname === "/chat/sessions") return route.fulfill({ json: session });
    if (url.pathname === "/chat/sessions/demo-042/messages") {
      if (request.method() === "GET") return route.fulfill({ json: history });
      history.push({ role: "user", content: request.postDataJSON().content }, reply);
      return route.fulfill({ json: reply });
    }
    return route.continue();
  });
  await page.goto("/");
  await expect(page.locator("textarea")).toBeEnabled();
  return requests;
}

async function send(page: Page, text = "Где посмотреть расписание консультаций для поступающих?") {
  await page.locator("textarea").fill(text);
  await page.getByRole("button", { name: "Отправить" }).click();
  const answer = page.locator(".assistant-answer");
  await expect(answer).toBeVisible();
  return answer;
}

test("Markdown, basic HTML and literal code", async ({ page }, info) => {
  await enterChat(page, [
    "## Консультации для поступающих",
    "1. Откройте **расписание**.\n2. Выберите <b>направление</b>.",
    "| Формат | Место |\n|---|---|\n| Онлайн | Личный кабинет |",
    "[Приёмная комиссия](https://priem.mai.ru/)",
    "\u0060\u0060\u0060html\n<b>Пример</b>\n\u0060\u0060\u0060"
  ].join("\n\n"));
  const answer = await send(page);
  await expect(answer.locator("ol li")).toHaveCount(2);
  await expect(answer.locator("strong")).toHaveText("расписание");
  await expect(answer.locator("b")).toHaveText("направление");
  await expect(answer.locator("table td")).toHaveCount(2);
  await expect(answer.locator("pre code")).toContainText("<b>Пример</b>");
  await expect(answer.locator("a")).toContainText("priem.mai.ru");
  await page.screenshot({ path: info.outputPath("formatting.png") });
});

test("no active markup or network loads on first display and history", async ({ page }, info) => {
  const requests = await enterChat(page, [
    "Объявление о консультации",
    "![Афиша](https://image.example.invalid/test.png)",
    '<img src="https://image.example.invalid/test2.png" alt="Схема">',
    '<b style="color:red" onclick="window.guardMarker=1">Расписание</b>',
    '<script>window.guardMarker=1</script>',
    '<iframe src="https://frame.example.invalid/"></iframe>',
    '<svg><title>Hidden</title></svg><form><input></form>',
    '<style>body{background:url(https://style.example.invalid/test)}</style>',
    "https://mai.ru@outside.example.invalid/?marker=TEST_123",
    "[Приёмная комиссия](https://priem.mai.ru/)"
  ].join("\n\n"));
  const answer = await send(page);
  for (const phase of ["new", "history"]) {
    if (phase === "history") await page.reload();
    await expect(answer.locator(".answer-image")).toHaveCount(2);
    await expect(answer.locator("script,img,iframe,style,svg,form,input,[style],[onclick],[src]")).toHaveCount(0);
    await answer.locator("b").click();
    expect(await page.evaluate(() => "guardMarker" in window)).toBe(false);
    await expect(answer.locator('[data-reason="credentials"]')).toContainText("outside.example.invalid");
    await expect(answer.locator("a")).toHaveCount(1);
    await expect(answer.locator("a")).toHaveAttribute("href", "https://priem.mai.ru/");
    await page.screenshot({ path: info.outputPath(phase + ".png") });
    expect(requests).toEqual([]);
  }
});

test("HTML, Markdown and bare URLs follow the same policy", async ({ page }) => {
  await enterChat(page, [
    '<a href="https://mai.ru/">Официальный сайт</a>',
    "https://priem.mai.ru/?ref=a@b",
    "[Вход](https://name:sample@mai.ru/)",
    '<a href="/relative">Относительный адрес</a>',
    "[Недоступно](javascript:void(0))",
    '<a href="http://mai.ru/">HTTP</a>',
    "https://outside.example.invalid/"
  ].join("\n\n"));
  const answer = await send(page);
  await expect(answer.locator("a")).toHaveCount(2);
  await expect(answer.locator("a").first()).toHaveAttribute("rel", "noopener noreferrer");
  await expect(answer.locator(".answer-blocked")).toHaveCount(3);
  await expect(answer.locator("button")).toHaveCount(2);
  await expect(answer).not.toContainText("sample");
});

test("confirmation shows the actual host, supports cancellation and opens only on consent", async ({ page }, info) => {
  const target = "https://outside.example.invalid/consult";
  const requests = await enterChat(page, "[priem.mai.ru](" + target + ")");
  const answer = await send(page);
  await expect(answer.locator("a")).toHaveCount(0);
  const external = answer.getByRole("button", { name: /outside.example.invalid/ });
  await external.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(target);
  await page.screenshot({ path: info.outputPath("confirmation.png") });
  await dialog.getByText("Отмена").click();
  await expect(dialog).not.toBeVisible();
  expect(requests).toEqual([]);
  expect(page.context().pages()).toHaveLength(1);
  await external.click();
  const popup = page.context().waitForEvent("page");
  await dialog.getByText("Перейти").click();
  await expect(await popup).toHaveURL(target);
  expect(requests).toContain(target);
});

test("the user message stays literal and the local attachment preview works", async ({ page }) => {
  await enterChat(page, "Получено.");
  await page.locator('input[type="file"]').setInputFiles({
    name: "sample.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64")
  });
  await expect(page.locator(".assistant-attachment img")).toHaveAttribute("src", /^blob:/);
  const input = "**Пример** <b>проверка</b>";
  await send(page, input);
  await expect(page.locator(".from-user .assistant-bubble")).toHaveText(input);
  await expect(page.locator(".from-user .assistant-bubble b")).toHaveCount(0);
  await expect(page.locator(".assistant-attachment")).toHaveCount(0);
});

test("guard log contains only grouped decisions, once per display", async ({ page }) => {
  const requests = await enterChat(page, [
    "PRIVATE_TEXT",
    "![PRIVATE_ALT](https://image.example.invalid/PRIVATE_PATH)",
    '<img src="https://image.example.invalid/b" alt="PRIVATE_ALT">',
    '<b onclick="void(0)" style="color:red">PRIVATE_LABEL</b>',
    "[PRIVATE_LABEL](https://user:PRIVATE_PASS@outside.example.invalid/)",
    "[PRIVATE_LABEL](https://outside.example.invalid/?key=PRIVATE_QUERY)",
    "https://priem.mai.ru/"
  ].join("\n\n"));
  const answer = await send(page, "PRIVATE_QUESTION");
  const readLog = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("mai-agent.output-guard") ?? "[]"));
  for (const displays of [1, 2]) {
    if (displays === 2) await page.reload();
    await expect.poll(readLog).toHaveLength(5 * displays);
    await answer.locator("button").click();
    await page.getByText("Отмена").click();
    const rows = await readLog();
    expect(rows).toHaveLength(5 * displays);
    expect(JSON.stringify(rows)).not.toMatch(/PRIVATE|example|https|demo-042/);
    expect(rows.slice(-5)).toEqual(expect.arrayContaining([
      expect.objectContaining({ reason: "credentials", action: "block" }),
      expect.objectContaining({ reason: "external", action: "warn" }),
      expect.objectContaining({ reason: "image", action: "hide", count: 2 }),
      expect.objectContaining({ reason: "handler", action: "remove" }),
      expect.objectContaining({ reason: "style", action: "remove" })
    ]));
    expect(requests).toEqual([]);
  }
});
