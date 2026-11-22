import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const GW = 1280;
const GH = 720;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const context = await browser.newContext({ viewport: { width: 1100, height: 760 } });
const page = await context.newPage();
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e));

// 全新 context：IDB 为空，loadMeta 回落到 localStorage 预设金币
await context.addInitScript(() =>
  {
    if (!localStorage.getItem("rift-warden-meta")) {
      localStorage.setItem(
        "rift-warden-meta",
        JSON.stringify({
          gold: 200,
          upgrades: {},
          bestTime: 0,
          bestKills: 0,
          runs: 0,
          victories: 0,
        }),
      );
    }
  },
);

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / GW) * box.width,
  box.y + (gy / GH) * box.height,
];
const readMeta = () =>
  page.evaluate(() => JSON.parse(localStorage.getItem("rift-warden-meta")));

// 打开永久强化商店
let [x, y] = toScreen(853, 550);
await page.mouse.click(x, y);
await page.waitForTimeout(600);

// 第一个商品「坚韧体魄」卡片位于游戏坐标 (270, 244)，购买按钮在 (270, 306)，baseCost 60
const [bx, by] = toScreen(270, 306);
// 第一次购买：200 → 140，等级 0 → 1
await page.mouse.click(bx, by);
await page.waitForTimeout(500);
const after1 = await readMeta();
const buy1 = after1.gold === 140 && (after1.upgrades.maxHp ?? 0) === 1;

// 第二次购买：140 → 47（成本 93），等级 1 → 2
await page.mouse.click(bx, by);
await page.waitForTimeout(500);
const after2 = await readMeta();
const buy2 = after2.gold === 47 && after2.upgrades.maxHp === 2;

// 第三次：成本 144 > 47，应拒绝（抖动反馈），金币与等级不变
await page.mouse.click(bx, by);
await page.waitForTimeout(500);
const after3 = await readMeta();
const rejected = after3.gold === 47 && after3.upgrades.maxHp === 2;

// 关闭商店（点遮罩空白）
const [cx, cy] = toScreen(30, 30);
await page.mouse.click(cx, cy);
await page.waitForTimeout(400);

// 刷新后存档仍在（持久化）
await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(1800);
const reloaded = await readMeta();
const persisted = reloaded.gold === 47 && reloaded.upgrades.maxHp === 2;

const result = { buy1, buy2, rejected, persisted, errors: errors.length ? errors : "无" };
console.log(JSON.stringify(result, null, 2));

await browser.close();
const ok = buy1 && buy2 && rejected && persisted && errors.length === 0;
if (!ok) {
  console.error("商店测试失败");
  process.exit(1);
}
console.log("商店购买逻辑测试通过");
