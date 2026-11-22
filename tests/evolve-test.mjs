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
const [sx, sy] = toScreen(950, 482);
await page.mouse.click(sx, sy);
await page.waitForTimeout(1800);

// 拉满起始武器 + 对应被动，并立即弹出升级
const choiceIds = await page.evaluate(() => window.__forceEvolve?.());
await page.waitForTimeout(700);
// 进化卡保底出现：返回的选项 id 中必须含 evo_ 前缀
const hasEvoCard = Array.isArray(choiceIds) && choiceIds.some((id) => id.startsWith("evo_"));
const evoIndex = choiceIds.findIndex((id) => id.startsWith("evo_"));
await page.screenshot({ path: "tests/v-evolve.png" });

// 精确选择进化卡所在位置（Digit1/2/3）
await page.keyboard.press(`Digit${evoIndex + 1}`);
await page.waitForTimeout(600);
const after = await page.evaluate(() => ({
  paused: window.__diag?.paused,
  weapons: window.__hud?.weapons,
}));
const evolved = after.weapons?.some((w) => w.id === "voidLance");

console.log(
  JSON.stringify(
    {
      hasEvoCard,
      evolved,
      choiceIds,
      afterPick: after,
      errors: errors.length ? errors : "无",
    },
    null,
    2,
  ),
);
await browser.close();
const ok = hasEvoCard && evolved && after.paused === false && errors.length === 0;
process.exit(ok ? 0 : 1);
