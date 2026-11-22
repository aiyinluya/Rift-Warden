import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";
const browser = await chromium.launch({ headless: true, executablePath: BROWSER_PATH });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
page.on("pageerror", (e) => console.log("PAGEERROR:", e.message, "\n", e.stack?.split("\n").slice(0, 4).join("\n")));
await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2600);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [box.x + (gx / 1280) * box.width, box.y + (gy / 720) * box.height];
await page.mouse.click(...toScreen(1046, 152)); // 双人合作
await page.waitForTimeout(300);
await page.mouse.click(...toScreen(950, 482)); // 开始战斗
await page.waitForTimeout(2600);
console.log("has coopState:", await page.evaluate(() => typeof window.__coopState));
await browser.close();
