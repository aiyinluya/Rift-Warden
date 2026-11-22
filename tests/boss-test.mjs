import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / 1280) * box.width,
  box.y + (gy / 720) * box.height,
];
let [sx, sy] = toScreen(950, 482);
await page.mouse.click(sx, sy);
await page.waitForTimeout(1500);

await page.evaluate(() => window.__spawnBoss?.());
await page.waitForTimeout(1500);
await page.screenshot({ path: "tests/v-boss.png" });
const hud1 = await page.evaluate(() => window.__hud);
console.log("Boss 血条出现:", !!hud1.bossHp, "初始比例:", hud1.bossHp?.ratio.toFixed(2));

// 让玩家自动战斗 8 秒，期间处理升级面板
for (let i = 0; i < 16; i++) {
  await page.keyboard.down(i % 2 ? "KeyD" : "KeyS");
  await page.waitForTimeout(450);
  await page.keyboard.up(i % 2 ? "KeyD" : "KeyS");
  const diag = await page.evaluate(() => window.__diag);
  if (diag?.paused) {
    [sx, sy] = toScreen(640, 382);
    await page.mouse.click(sx, sy);
  }
}
await page.screenshot({ path: "tests/v-boss2.png" });
const hud2 = await page.evaluate(() => window.__hud);
console.log("战斗后 Boss 比例:", hud2.bossHp?.ratio.toFixed(2), "（应下降）");
console.log("控制台错误:", errors.length ? errors : "无");

await browser.close();
process.exit(errors.length ? 1 : 0);
