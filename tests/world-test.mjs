import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push("PAGEERROR: " + e));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
await page.mouse.click(
  box.x + (950 / 1280) * box.width,
  box.y + (482 / 720) * box.height,
);
await page.waitForTimeout(1600);

const checks = {};

/** 若升级卡/模态弹出则选第一项关闭，避免暂停状态干扰时序断言 */
async function dismissOverlay() {
  for (let i = 0; i < 3; i++) {
    const open = await page.evaluate(() => !!window.__diag?.overlay);
    if (!open) return;
    await page.keyboard.press("Digit1");
    await page.waitForTimeout(250);
  }
}

// 1. 大世界尺寸：必须显著大于视口
const w0 = await page.evaluate(() => window.__world());
checks.world_oversized = w0.world.w === 4400 && w0.world.h === 3200 &&
  w0.world.w > 1280 && w0.world.h > 720;

// 2. 玩家出生于世界中心
checks.spawn_at_center =
  Math.abs(w0.player.x - 2200) < 60 && Math.abs(w0.player.y - 1600) < 60;

// 3. 道具四类齐全且数量充足
checks.props_all_kinds =
  w0.counts.pillar > 0 && w0.counts.crystal > 0 &&
  w0.counts.rift > 0 && w0.counts.bones > 0;
checks.props_count = Object.values(w0.counts).reduce((a, b) => a + b, 0) >= 15;

// 4. 出生安全圈：中心 230px 内无固体/裂隙
const blocked = w0.props.filter(
  (p) => Math.hypot(p.x - 2200, p.y - 1600) < 230 && p.kind !== "bones",
);
checks.safe_spawn_circle = blocked.length === 0;

// 5. 摄像机跟随：向东移动后镜头 scrollX 必须增长
await dismissOverlay();
await page.keyboard.down("KeyD");
await page.waitForTimeout(1600);
await page.keyboard.up("KeyD");
await dismissOverlay();
const w1 = await page.evaluate(() => window.__world());
checks.camera_follows = w1.cam.x > w0.cam.x + 40 && w1.player.x > w0.player.x + 40;
await page.screenshot({ path: "tests/v-world.png" });

// 6. 水晶可破坏：水晶计数减少，且碎裂瞬间掉落宝石（可能随即被磁吸）
const beforeCrystals = (await page.evaluate(() => window.__world())).counts.crystal;
const beforeGems = (await page.evaluate(() => window.__state())).gemsCollected;
const beforePickups = (await page.evaluate(() => window.__diag)).pickups;
const shattered = await page.evaluate(() => window.__breakCrystal());
// __diag 按 120ms 节奏刷新，等待覆盖两个周期避免读到碎裂前的陈旧快照
await page.waitForTimeout(300);
const afterPickups = (await page.evaluate(() => window.__diag)).pickups;
const afterGems = (await page.evaluate(() => window.__state())).gemsCollected;
const afterCrystals = (await page.evaluate(() => window.__world())).counts.crystal;
// 守恒判定：3 颗宝石要么还在地上、要么已被吸收，磁吸边缘的部分吸收也成立
const gemsAccounted =
  (afterPickups - beforePickups) + (afterGems - beforeGems) >= 3;
checks.crystal_shatters_gems =
  shattered === true && afterCrystals === beforeCrystals - 1 && gemsAccounted;

// 7. 裂隙喷怪：prime 后下一次 update 立即吐怪
await dismissOverlay();
const beforeEnemies = (await page.evaluate(() => window.__diag)).enemies;
await page.evaluate(() => window.__primeRifts());
await page.waitForTimeout(400);
await dismissOverlay();
const afterEnemies = (await page.evaluate(() => window.__diag)).enemies;
// 轮询兜底：升级卡/帧时序可能让首次 update 延迟，最多等 2s
let riftOk = afterEnemies >= beforeEnemies + 2;
for (let i = 0; i < 8 && !riftOk; i++) {
  await page.waitForTimeout(200);
  const n = (await page.evaluate(() => window.__diag)).enemies;
  if (n >= beforeEnemies + 2) riftOk = true;
}
checks.rift_summons = riftOk;

// 8. Boss 眩晕状态机
await page.evaluate(() => window.__spawnBoss());
await page.waitForTimeout(300);
const stunned = await page.evaluate(() => window.__stunBoss());
checks.boss_stun = stunned === true;

console.log(JSON.stringify(checks, null, 2));
console.log("错误:", errors.length ? errors : "无");
await browser.close();

const ok = Object.values(checks).every(Boolean);
if (!ok || errors.length) {
  console.error("大世界测试失败");
  process.exit(1);
}
console.log("大世界测试通过");
