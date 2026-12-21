import { chromium } from "playwright-core";
import assert from "node:assert/strict";
process.loadEnvFile(".dev.vars");
const browser = await chromium.launch({ channel: "chrome" });
try {
  const page = await browser.newPage({
    httpCredentials: {
      username: "admin",
      password: process.env.ADMIN_PASSWORD,
      origin: "http://localhost:8794",
    },
  });
  page.setDefaultTimeout(4000);
  page.on("pageerror", (e) => console.log(e.message));
  page.on("dialog", (d) => {
    console.log(d.message());
    d.dismiss();
  });
  await page.goto("http://localhost:8794/manage");
  await page.waitForSelector("#entries tr");
  await page.click("#rules");
  await page.waitForSelector("#list tr");
  await page.click("#editDefault");
  await page.waitForSelector("#source");
  assert(await page.isHidden("#conditions"));
  await page.click("#cancel");
  await page.click("#add");
  assert(await page.isVisible("#ipHelp"));
  assert(await page.isVisible("#ips"));
  assert(await page.isVisible("#source"));
  await page.click("#cancel");
  console.log("관리자 화면 확인 완료");
} finally {
  await browser.close();
}
