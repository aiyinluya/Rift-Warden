import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const URL = "http://localhost:5173/";
const GW = 1280;
const GH = 720;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e));

await gotoPage(page, URL, { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / GW) * box.width,
  box.y + (gy / GH) * box.height,
];
const [sx, sy] = toScreen(640, 496);
await page.mouse.click(sx, sy);
await page.waitForTimeout(1800);

// 先清掉升级卡，再刷全部四类普通怪 + Boss，短窗口内立即截图
const clearPanelsNow = async () => {
  for (let i = 0; i < 8; i++) {
    const d = await page.evaluate(() => window.__diag);
    if (!d?.paused) return;
    await page.keyboard.press("Digit1");
    await page.waitForTimeout(250);
  }
};
await clearPanelsNow();
await page.evaluate(() => {
  for (const k of ["slime", "bat", "wisp", "brute"]) {
    for (let i = 0; i < 7; i++) window.__spawnKind?.(k);
  }
  window.__spawnBoss?.();
});
await page.waitForTimeout(600);
await page.screenshot({ path: "tests/art-enemies.png" });
await page.waitForTimeout(1800);
// 处理可能的升级卡
const clearPanels = async () => {
  for (let i = 0; i < 8; i++) {
  const d = await page.evaluate(() => window.__diag);
    if (!d?.paused) return;
    await page.keyboard.press("Digit1");
  await page.waitForTimeout(400);
  }
};
await clearPanels();
await page.waitForTimeout(2500);
await clearPanels();
// 把玩家附近的 Boss 引到画面中：等待并持续截图
await page.waitForTimeout(1500);
await clearPanels();
await page.screenshot({ path: "tests/art-boss.png" });

const diag = await page.evaluate(() => window.__diag);
console.log(JSON.stringify({ diag, errors }, null, 2));
await browser.close();
