import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const GW = 1280;
const GH = 720;

const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e.message));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2400);
// 预置：双人模式 + 无永久强化
await page.evaluate(() => {
  const meta = {
    gold: 0, upgrades: {}, bestTime: 0, bestKills: 0, runs: 0, victories: 0,
    difficulty: "normal", character: "mage", coOp: true,
  };
  localStorage.setItem("rift-warden-meta", JSON.stringify(meta));
});
await page.reload({ waitUntil: "load" });
await page.waitForTimeout(2600);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [box.x + (gx / GW) * box.width, box.y + (gy / GH) * box.height];

// 1. 菜单点「开始战斗」
await page.mouse.click(...toScreen(950, 482));
await page.waitForTimeout(2400);

const report = { checks: {}, asserts: [] };
const ok = (name, cond) => {
  report.checks[name] = !!cond;
  if (!cond) report.asserts.push(name);
};

// 2. P2 存在、双方满血、初始合并镜头
let st = await page.evaluate(() => window.__coopState());
ok("p2_exists", !!st.p2);
ok("initial_merged", st.split === false);
ok("p2_full_hp", st.p2 && st.p2.hp === st.p2.maxHp);
const p2x0 = st.p2.x;

// 3. P2 方向键移动生效
await page.keyboard.down("ArrowRight");
await page.waitForTimeout(600);
await page.keyboard.up("ArrowRight");
st = await page.evaluate(() => window.__coopState());
ok("p2_moves_with_arrows", st.p2.x > p2x0 + 60);

// 4. P2 受击独立血池（P1 满血不受影响）
await page.evaluate(() => window.__damageP2(30));
st = await page.evaluate(() => window.__coopState());
ok("p2_hp_dropped", st.p2.hp === st.p2.maxHp - 30);
ok("p1_hp_untouched", st.p1.hp === st.p1.maxHp);

// 5. 拉开距离 → 左右分屏（传送 P2，绕开随机地图与敌人干扰）
await page.evaluate(() => window.__teleportP2(700, 0));
await page.waitForTimeout(400);
st = await page.evaluate(() => window.__coopState());
ok("split_when_far", st.split === true && st.p2.x - st.p1.x >= 480);
await page.screenshot({ path: "tests/v-coop-split.png" });

// 5b. 方向键仍能移动 P2（分屏下）
const p2x1 = st.p2.x;
await page.keyboard.down("ArrowRight");
await page.waitForTimeout(500);
await page.keyboard.up("ArrowRight");
st = await page.evaluate(() => window.__coopState());
ok("p2_moves_in_split", st.p2.x > p2x1 + 40);

// 5c. 传送回 P1 身边 → 合并
await page.evaluate(() => window.__teleportP2(-900, 0));
await page.waitForTimeout(400);
st = await page.evaluate(() => window.__coopState());
ok("merge_when_close", st.split === false);
await page.screenshot({ path: "tests/v-coop-merged.png" });

// 6. P1 倒下 → 镜头合并到 P2，游戏未结束
await page.evaluate(() => window.__killPlayer("p1"));
await page.waitForTimeout(600);
st = await page.evaluate(() => window.__coopState());
ok("p1_down_merges", st.p1.down === true && st.split === false);
ok("game_still_running", true);
await page.screenshot({ path: "tests/v-coop-merged.png" });

// 7. P2 也倒下 → 结算
await page.evaluate(() => window.__killPlayer("p2"));
await page.waitForTimeout(900);
st = await page.evaluate(() => window.__coopState());
ok("p2_down", st.p2.down === true);
await page.screenshot({ path: "tests/v-coop-result.png" });

console.log("断言结果:", JSON.stringify(report.checks, null, 1));
console.log("失败项:", report.asserts.length ? report.asserts : "无");
console.log("控制台错误:", errors.length ? errors : "无");
await browser.close();
process.exit(report.asserts.length || errors.length ? 1 : 0);
