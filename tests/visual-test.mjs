import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const URL = "http://localhost:5173/";
const GW = 1280;
const GH = 720;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e));

await gotoPage(page, URL, { waitUntil: "load" });
await page.waitForTimeout(2500);
await page.screenshot({ path: "tests/v-menu.png" });

const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [box.x + (gx / GW) * box.width, box.y + (gy / GH) * box.height];

// 点击「开始战斗」（游戏坐标 640,462）
let [sx, sy] = toScreen(950, 482); // 主菜单「开始战斗」
await page.mouse.click(sx, sy);
await page.waitForTimeout(2000);

const inGame = await page.evaluate(() => !!window.__hud);
console.log("进入战斗:", inGame);

let levelUps = 0;
let bossSeen = false;
const patterns = [
  ["KeyD", 2000],
  ["KeyS", 2000],
  ["KeyA", 2000],
  ["KeyW", 2000],
];
let panelShot = false;
for (let round = 0; round < 8; round++) {
  for (const [key, dur] of patterns) {
    await page.keyboard.down(key);
    const slices = Math.ceil(dur / 500);
    for (let i = 0; i < slices; i++) {
      await page.waitForTimeout(500);
      const diag = await page.evaluate(() => window.__diag);
      if (diag?.paused) {
        levelUps++;
        if (!panelShot) {
          await page.screenshot({ path: "tests/v-levelup.png" });
          panelShot = true;
        }
        // 数字键 1 选择第一张卡，比坐标点击更稳定
        await page.keyboard.press("Digit1");
        await page.waitForTimeout(300);
      }
      const hud = await page.evaluate(() => window.__hud);
      if (hud?.bossHp) bossSeen = true;
    }
    await page.keyboard.up(key);
  }
}

await page.screenshot({ path: "tests/v-battle.png" });

// 验证 ESC 暂停菜单
await page.keyboard.press("Escape");
await page.waitForTimeout(600);
await page.screenshot({ path: "tests/v-pause.png" });
await page.keyboard.press("Escape");
await page.waitForTimeout(400);

const finalHud = await page.evaluate(() => window.__hud);
const finalDiag = await page.evaluate(() => window.__diag);

console.log(JSON.stringify({
  errors,
  levelUps,
  bossSeen,
  hud: finalHud && {
    level: finalHud.level,
    kills: finalHud.kills,
    gold: finalHud.gold,
    hp: Math.round(finalHud.hp),
    maxHp: finalHud.maxHp,
    weapons: finalHud.weapons.length,
    passives: finalHud.passives.length,
  },
  diag: finalDiag,
}, null, 2));

await browser.close();
process.exit(errors.length ? 1 : 0);
