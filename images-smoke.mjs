import { chromium } from "playwright-core";
import assert from "node:assert/strict";
process.loadEnvFile(".dev.vars");
const origin = "http://localhost:8794";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    httpCredentials: {
      username: "admin",
      password: process.env.ADMIN_PASSWORD,
      origin,
    },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  page.setDefaultTimeout(6500);
  page.on("dialog", (d) => (d.type() === "confirm" ? d.accept() : d.dismiss()));
  page.on("pageerror", (e) => console.log(e.message));
  page.on("response", (r) => {
    if (!r.ok()) console.log(r.status(), r.url());
  });
  await page.setViewportSize({ width: 2200, height: 900 });
  await page.setContent(
    "<body style='background:linear-gradient(120deg,teal,white)'>WebP</body>",
  );
  const buffer = await page.screenshot();
  await page.goto(origin + "/manage");
  await page.click("#images");
  const name = "테스트-" + Date.now();
  await page.setInputFiles(
    "#pick",
    [1, 2].map((i) => ({
      name: name + i + ".png",
      mimeType: "image/png",
      buffer,
    })),
  );
  const cards = page.locator("#gallery article").filter({ hasText: name });
  await cards.nth(1).waitFor();
  const previous = await page.inputValue("#domain");
  async function saveDomain(value) {
    await page.fill("#domain", value);
    const result = page.waitForResponse((r) =>
      r.url().endsWith("/manage/image-domain"),
    );
    await page.click("#domainSave");
    assert.equal((await result).status(), 200);
    await page.waitForFunction(
      (v) =>
        document.querySelector("#example").textContent.includes(v + "/images/"),
      value ? "https://" + value : origin,
    );
  }
  try {
    await saveDomain("cocomostvitamin.help");
    await page.reload();
    await page.click("#images");
    await page.waitForSelector("#domain:enabled");
    assert.equal(await page.inputValue("#domain"), "cocomostvitamin.help");
    await cards.first().getByText("링크 복사").click();
    await cards.first().getByText("복사 완료").waitFor();
    assert.ok(
      (await page.evaluate(() => navigator.clipboard.readText())).startsWith(
        "https://cocomostvitamin.help/images/",
      ),
    );
    await saveDomain("");
    await cards.first().getByText("링크 복사").waitFor();
    for (let i = 0; i < 2; i++) {
      const c = cards.first();
      await c.locator(".thumb").click();
      await page.locator("#large").evaluate((img) => img.decode());
      assert.equal(
        await page.locator("#large").evaluate((img) => img.naturalWidth),
        1920,
      );
      await page.keyboard.press("Escape");
      await c.getByText("링크 복사").click();
      await c.getByText("복사 완료").waitFor();
      const url = await page.evaluate(() => navigator.clipboard.readText());
      assert.ok(url.startsWith(origin + "/images/"));
      const r = await fetch(url);
      assert.equal(r.headers.get("content-type"), "image/webp");
      assert.equal(
        Buffer.from(await r.arrayBuffer()).toString("ascii", 8, 12),
        "WEBP",
      );
      await Promise.all([
        page.waitForResponse((r) => r.request().method() === "DELETE"),
        c.getByText("삭제").click(),
      ]);
      assert.equal((await fetch(url)).status, 404);
    }
  } finally {
    await saveDomain(previous);
  }
  console.log("이미지 등록, WebP 변환, 미리보기, 링크 복사, 삭제 확인");
} finally {
  await browser.close();
}
