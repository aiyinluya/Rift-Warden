import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2000);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / 1280) * box.width,
  box.y + (gy / 720) * box.height,
];
let [sx, sy] = toScreen(640, 496);
await page.mouse.click(sx, sy);
await page.waitForTimeout(1200);

// 开启压力模式制造满屏敌人
await page.evaluate(() => window.__stress?.(true));

// 持续战斗并处理升级，跑 25 秒积累采样
const moves = ["KeyD", "KeyS", "KeyA", "KeyW"];
const start = Date.now();
let mi = 0;
while (Date.now() - start < 25_000) {
  await page.keyboard.down(moves[mi % 4]);
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(450);
    const diag = await page.evaluate(() => window.__diag);
    if (diag?.paused) {
      [sx, sy] = toScreen(640, 382);
      await page.mouse.click(sx, sy);
    }
  }
  await page.keyboard.up(moves[mi % 4]);
  mi++;
}

const result = await page.evaluate(() => ({
  subsystem: window.__perfReport?.(),
  frameMs: window.__frameMs,
  diag: window.__diag,
}));
console.log("敌人/投射物:", JSON.stringify(result.diag));
console.log("最近帧逻辑耗时(ms):", result.frameMs);
console.log("子系统平均/峰值耗时(ms):");
for (const [k, v] of Object.entries(result.subsystem ?? {})) {
  if (k === "__frames") continue;
  console.log(`  ${k.padEnd(12)} avg=${String(v.avg).padStart(7)}  max=${String(v.max).padStart(7)}`);
}
console.log("错误:", errors.length ? errors : "无");
await browser.close();
process.exit(errors.length ? 1 : 0);
