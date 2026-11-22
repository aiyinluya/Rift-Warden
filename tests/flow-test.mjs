import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const GW = 1280;
const GH = 720;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e + "\nSTACK: " + e.stack));

const box0 = await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / GW) * box.width,
  box.y + (gy / GH) * box.height,
];

const readMeta = () =>
  page.evaluate(() => {
    const raw = localStorage.getItem("rift-warden-meta");
    return raw ? JSON.parse(raw) : null;
  });

const enterBattle = async () => {
  const [x, y] = toScreen(950, 482);
  await page.mouse.click(x, y);
  await page.waitForTimeout(1600);
  return page.evaluate(() => !!window.__hud);
};
const backToMenu = async () => {
  const [x, y] = toScreen(640, 574); // 结算面板「返回主菜单」
  await page.mouse.click(x, y);
  await page.waitForTimeout(700);
};

// ── 胜利流程 ──────────────────────────────────────────────
const inGame1 = await enterBattle();
const base = (await readMeta()) ?? { gold: 0, runs: 0, victories: 0, bestKills: 0 };
await page.evaluate(() => {
  const s = window.__state();
  s.kills = 55;
  // 局内金币统一走共享金币池（双人改造后 RunState.gold 不再参与结算）
  window.__addGold(123);
  window.__winRun();
});
await page.waitForTimeout(800);
await page.screenshot({ path: "tests/v-victory.png" });
await backToMenu();

// 刷新页面，验证存档持久化
await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(1800);
const afterWin = await readMeta();
const winPersisted =
  afterWin &&
  afterWin.victories === (base.victories ?? 0) + 1 &&
  afterWin.runs === (base.runs ?? 0) + 1 &&
  afterWin.gold === (base.gold ?? 0) + 123 &&
  afterWin.bestKills >= 55;

// ── 失败流程 ──────────────────────────────────────────────
const inGame2 = await enterBattle();
const base2 = await readMeta();
await page.evaluate(() => {
  window.__addGold(40);
  window.__killPlayer();
});
await page.waitForTimeout(800);
await page.screenshot({ path: "tests/v-gameover.png" });
await backToMenu();

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(1800);
const afterLose = await readMeta();
const losePersisted =
  afterLose &&
  afterLose.victories === afterWin.victories && // 失败不增加胜场
  afterLose.runs === base2.runs + 1 &&
  afterLose.gold === base2.gold + 40;

// ── 回菜单后能再次正常开局（流程闭环）──────────────────────
const inGame3 = await enterBattle();

const result = {
  inGame1,
  winPersisted,
  inGame2,
  losePersisted,
  inGame3,
  afterWin,
  afterLose,
  errors: errors.length ? errors : "无",
};
console.log(JSON.stringify(result, null, 2));

await browser.close();
const ok =
  inGame1 && winPersisted && inGame2 && losePersisted && inGame3 && errors.length === 0;
if (!ok) {
  console.error("结算流程测试失败");
  process.exit(1);
}
console.log("结算与存档流程测试通过");
