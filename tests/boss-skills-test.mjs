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
await page.waitForTimeout(1600);

// 召唤 Boss
await page.evaluate(() => window.__spawnBoss());
await page.waitForTimeout(400);

const checks = {};

// 1. nova：强制施法后应立即出现 1 个预警区，爆发后清零
const novaKind = await page.evaluate(() => window.__bossCast("nova"));
checks.nova_cast = novaKind === "nova";
checks.nova_hazard = (await page.evaluate(() => window.__bossHazards())) === 1;
await page.waitForTimeout(1700); // 预警 900ms + 爆发淡出 260ms（无头 30fps 帧量化留余量）
checks.nova_cleared = (await page.evaluate(() => window.__bossHazards())) === 0;

// 2. summon：敌人数量应增加，且无预警区残留
const before = (await page.evaluate(() => window.__diag)).enemies;
const summonKind = await page.evaluate(() => window.__bossCast("summon"));
checks.summon_cast = summonKind === "summon";
await page.waitForTimeout(300);
const after = (await page.evaluate(() => window.__diag)).enemies;
checks.summon_added = after > before;
checks.summon_no_hazard = (await page.evaluate(() => window.__bossHazards())) === 0;

// 3. charge：出现矩形预警，爆发后 Boss 进入冲锋，预警随后清零
const chargeKind = await page.evaluate(() => window.__bossCast("charge"));
checks.charge_cast = chargeKind === "charge";
checks.charge_hazard = (await page.evaluate(() => window.__bossHazards())) === 1;
await page.waitForTimeout(1500); // 预警 750ms + 冲锋 + 淡出（无头帧量化留余量）
checks.charge_cleared = (await page.evaluate(() => window.__bossHazards())) === 0;

// 4. 暂停时技能应冻结：打开暂停后预警数量不再推进（无新增）
await page.evaluate(() => window.__bossCast("nova"));
const h1 = await page.evaluate(() => window.__bossHazards());
await page.mouse.click(...toScreen(640, 382)); // 聚焦 canvas，确保键盘事件被 Phaser 捕获
await page.waitForTimeout(150);
await page.keyboard.press("Escape");
await page.waitForTimeout(1400); // 超过预警周期，暂停下不应爆发消失
const diagPaused = await page.evaluate(() => window.__diag.paused);
const overlayShown = await page.evaluate(() => window.__diag.overlay);
const h2 = await page.evaluate(() => window.__bossHazards());
checks.pause_frozen = diagPaused === true && overlayShown === true && h2 === h1;
if (!checks.pause_frozen) console.log("DEBUG pause:", { diagPaused, overlayShown, h1, h2 });
await page.keyboard.press("Escape"); // 恢复
await page.waitForTimeout(300);
const resumed = await page.evaluate(() => ({
  paused: window.__diag.paused,
  overlay: window.__diag.overlay,
}));
checks.resume_clears_overlay = resumed.paused === false && resumed.overlay === false;
if (!checks.resume_clears_overlay) console.log("DEBUG resume:", resumed);

await page.screenshot({ path: "tests/v-boss-skills.png" });

console.log(JSON.stringify(checks, null, 2));
console.log("错误:", errors.length ? errors : "无");
await browser.close();

const ok = Object.values(checks).every(Boolean) && errors.length === 0;
if (!ok) {
  console.error("Boss 技能测试失败");
  process.exit(1);
}
console.log("Boss 技能测试通过");
