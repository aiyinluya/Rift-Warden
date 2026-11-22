import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const GW = 1280;
const GH = 720;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / GW) * box.width,
  box.y + (gy / GH) * box.height,
];
await page.mouse.click(...toScreen(950, 482)); // 主菜单「开始战斗」
await page.waitForTimeout(1600);

const checks = {};

// 1. 升级卡鼠标点击：触发一次升级，点中间卡片，overlay 必须关闭
await page.evaluate(() => {
  const s = window.__state();
  window.__grantXp(s.xpNext - s.xp + 1);
});
await page.waitForTimeout(500);
const cardOpen = await page.evaluate(() => window.__diag.overlay);
await page.mouse.click(...toScreen(640, 382)); // 中间升级卡（cy=360 + 22）
await page.waitForTimeout(400);
const cardClosed = await page.evaluate(() => window.__diag.overlay);
checks.levelup_mouse_click = cardOpen === true && cardClosed === false;

// 2. 暂停菜单“继续”按钮鼠标点击
await page.keyboard.press("Escape");
await page.waitForTimeout(500);
const pauseOpen = await page.evaluate(() => window.__diag.overlay);
await page.mouse.click(...toScreen(640, 276)); // “继 续”按钮（cy-84）
await page.waitForTimeout(400);
const pauseClosed = await page.evaluate(() => window.__diag.overlay);
checks.pause_mouse_click = pauseOpen === true && pauseClosed === false;

// 3. 镜头滚动后升级卡鼠标点击仍命中（大世界回归保护）
await page.keyboard.down("KeyD");
await page.waitForTimeout(1400);
await page.keyboard.up("KeyD");
await page.evaluate(() => {
  const s = window.__state();
  window.__grantXp(s.xpNext - s.xp + 1);
});
await page.waitForTimeout(500);
const scrolledCam = await page.evaluate(() => window.__world().cam.x);
const cardOpen2 = await page.evaluate(() => window.__diag.overlay);
await page.mouse.click(...toScreen(640, 382));
await page.waitForTimeout(400);
const cardClosed2 = await page.evaluate(() => window.__diag.overlay);
checks.levelup_click_after_scroll =
  scrolledCam > 40 && cardOpen2 === true && cardClosed2 === false;

// 4. 全屏按钮与 F 键：无头环境可能拒绝全屏请求，但不得抛错/卡死
// 全屏悬浮按钮已移除：改为仅验证 F 键切换不报错
await page.waitForTimeout(200);
await page.keyboard.press("KeyF");
await page.waitForTimeout(200);
checks.fullscreen_no_crash = errors.length === 0;

console.log(JSON.stringify(checks, null, 2));
console.log("错误:", errors.length ? errors : "无");
await browser.close();

const ok = Object.values(checks).every(Boolean) && errors.length === 0;
if (!ok) {
  console.error("鼠标交互测试失败");
  process.exit(1);
}
console.log("鼠标交互测试通过");
