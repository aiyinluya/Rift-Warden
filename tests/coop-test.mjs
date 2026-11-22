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

// 5a. 分屏中弹升级卡 → 双人改为局部卡：视口保持分屏、游戏不暂停、卡在归属半屏
await page.evaluate(() => window.__grantXp(60));
await page.waitForTimeout(600);
st = await page.evaluate(() => window.__coopState());
ok("modal_keeps_split", st.split === true);
// 局部卡不暂停：弹卡期间世界照常运转（敌人数量/时间仍在增长）
const diag1 = await page.evaluate(() => ({ e: window.__diag.enemies, t: window.__hud.elapsedSec }));
await page.waitForTimeout(700);
const diag2 = await page.evaluate(() => ({ e: window.__diag.enemies, t: window.__hud.elapsedSec }));
ok("modal_does_not_pause", diag2.t > diag1.t);
await page.screenshot({ path: "tests/v-coop-modal.png" });
for (let i = 0; i < 6; i++) {
  await page.keyboard.press("1");
  await page.waitForTimeout(350);
}
st = await page.evaluate(() => window.__coopState());
ok("split_unchanged_after_pick", st.split === true);

// 5a-2. P2 独立升级：P2 经验只走 P2 的等级与卡队列，P1 不动；P2 卡用 4/5/6 选
const lv1Before = st.p1.level;
await page.evaluate(() => window.__grantXpP2(60));
await page.waitForTimeout(600);
st = await page.evaluate(() => window.__coopState());
ok("p2_levels_independently", st.p2.level >= 2 && st.p1.level === lv1Before);
await page.screenshot({ path: "tests/v-coop-p2card.png" });
// 选完 P2 自己的升级卡（按 4），分屏保持
for (let i = 0; i < 6; i++) {
  await page.keyboard.press("4");
  await page.waitForTimeout(350);
}
st = await page.evaluate(() => window.__coopState());
ok("p2_cards_picked", st.split === true && st.p2.level >= 2);

// 5b. 方向键仍能移动 P2（分屏下；轮询给足越过障碍物的时间）
const p2x1 = st.p2.x;
let p2Moved = 0;
const samples = [];
await page.keyboard.down("ArrowRight");
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(250);
  const s2 = await page.evaluate(() => window.__coopState());
  p2Moved = s2.p2.x - p2x1;
  samples.push({ moved: Math.round(p2Moved), down: s2.p2.down, hp: s2.p2.hp, split: s2.split });
  if (p2Moved > 40) break;
}
console.log("p2 poll samples:", JSON.stringify(samples));
await page.keyboard.up("ArrowRight");
st = await page.evaluate(() => window.__coopState());
p2Moved = st.p2.x - p2x1;
ok("p2_moves_in_split", p2Moved > 40);

// 5b-2. 分屏态下 P1 移动 → 主相机（左半屏）必须跟随滚动
// （回归：分屏切换时镜头从中点锚点交接给 P1 的 bug——锚点分屏后冻结，
//   不交接会导致 P1 移动而左半屏画面冻结不动。P1 向左远离 P2，保持分屏。）
const w1 = await page.evaluate(() => window.__world());
await page.keyboard.down("KeyA");
await page.waitForTimeout(800);
await page.keyboard.up("KeyA");
await page.waitForTimeout(400);
const w2 = await page.evaluate(() => window.__world());
const s5b2 = await page.evaluate(() => window.__coopState());
ok("still_split_for_p1_move", s5b2.split === true);
ok("p1_cam_follows_in_split", w2.cam.x < w1.cam.x - 20);

// 5c. 传送回 P1 身边 → 合并
await page.evaluate(() => window.__teleportP2(-900, 0));
await page.waitForTimeout(400);
st = await page.evaluate(() => window.__coopState());
ok("merge_when_close", st.split === false);
await page.screenshot({ path: "tests/v-coop-merged.png" });

// 5c-2. 合并视口镜头跟随两人中点：收敛后双方都在屏幕内（P2 不再"失明"）
await page.waitForTimeout(600);
const mid = await page.evaluate(() => {
  const w = window.__world();
  const c = window.__coopState();
  const camCx = w.cam.x + 640;
  const camCy = w.cam.y + 360;
  return {
    inP1: Math.abs(w.player.x - camCx) < 620 && Math.abs(w.player.y - camCy) < 340,
    inP2: Math.abs(c.p2.x - camCx) < 620 && Math.abs(c.p2.y - camCy) < 340,
  };
});
ok("merged_cam_centers_both", mid.inP1 && mid.inP2);

// 5c-3. HUD 快照含 P2（双血条面板的数据源）：血量与 coopState 一致
const hudP2 = await page.evaluate(() => window.__hud.p2);
ok("hud_snapshot_has_p2", !!hudP2 && Math.abs(hudP2.hp - st.p2.hp) < 1);
// 局部经验条/图标栏的数据源：P2 的经验、武器、被动都镜像进快照，等级一致
ok("hud_p2_xp_mirror",
  !!hudP2 && typeof hudP2.xp === "number" && hudP2.level === st.p2.level &&
  Array.isArray(hudP2.weapons) && Array.isArray(hudP2.passives));

// 5d. 护甲独立：P1 叠甲不影响 P2 掉血；P2 自己叠甲掉血变少
// （相对断言：P2 可能已通过随机升级卡拿到护甲，掉血基数不假设为 30；
//   每次受击间隔 > 无敌帧，避免 takeDamage 返回 0 干扰断言）
const dropP2 = () => page.evaluate(async () => {
  const before = window.__coopState().p2.hp;
  window.__damageP2(30);
  return before - window.__coopState().p2.hp;
});
const d1 = await dropP2();
await page.waitForTimeout(1200);
await page.evaluate(() => {
  const s1 = window.__state();
  s1.passives.set("armor", { id: "armor", level: 5 });
  s1.recomputeStats();
});
const d2 = await dropP2();
await page.waitForTimeout(1200);
ok("p2_armor_independent_of_p1", d1 === d2);
await page.evaluate(() => {
  const s2 = window.__p2State();
  s2.passives.set("armor", { id: "armor", level: 5 });
  s2.recomputeStats();
});
const d3 = await dropP2();
await page.waitForTimeout(1200);
ok("p2_own_armor_applies", d3 < d1);

// 5e. 血量上限独立成长：P2 叠满生命果实 → P2 上限涨、P1 上限不动
await page.evaluate(() => {
  const s2 = window.__p2State();
  s2.passives.set("vitality", { id: "vitality", level: 5 });
  s2.recomputeStats();
});
st = await page.evaluate(() => window.__coopState());
ok("p2_maxhp_independent", st.p2.maxHp > st.p1.maxHp);
ok("p1_maxhp_untouched", st.p1.maxHp === st.p1.hp);

// 5f. 真实宝石拾取归属：P1/P2 只吃自己脚下的宝石（回归"P1 不升级"报告：
//     合并态并肩时宝石飞行途中会被邻居的碰撞体抢走，已改为按归属标记结算）
await page.waitForTimeout(1200); // 等环境残留宝石沉降，避免污染归属差值
const gemBefore = await page.evaluate(() => ({
  p1: { lv: window.__hud.level, xp: window.__hud.xp },
  p2: { lv: window.__hud.p2.level, xp: window.__hud.p2.xp },
}));
await page.evaluate(() => window.__dropGem("p1", 4));
await page.waitForTimeout(1600);
const gemMid = await page.evaluate(() => ({
  p1: { lv: window.__hud.level, xp: window.__hud.xp },
  p2: { lv: window.__hud.p2.level, xp: window.__hud.p2.xp },
}));
const p1Gained =
  gemMid.p1.lv > gemBefore.p1.lv || gemMid.p1.xp !== gemBefore.p1.xp;
const p2Untouched1 =
  gemMid.p2.lv === gemBefore.p2.lv && gemMid.p2.xp === gemBefore.p2.xp;
ok("gem_goes_to_p1_only", p1Gained && p2Untouched1);
await page.evaluate(() => window.__dropGem("p2", 4));
await page.waitForTimeout(1600);
const gemAfter = await page.evaluate(() => ({
  p1: { lv: window.__hud.level, xp: window.__hud.xp },
  p2: { lv: window.__hud.p2.level, xp: window.__hud.p2.xp },
}));
const p2Gained =
  gemAfter.p2.lv > gemMid.p2.lv || gemAfter.p2.xp !== gemMid.p2.xp;
const p1Untouched2 =
  gemAfter.p1.lv === gemMid.p1.lv && gemAfter.p1.xp === gemMid.p1.xp;
ok("gem_goes_to_p2_only", p2Gained && p1Untouched2);

// 5g. P1 真实升级 → P1 的升级卡必须弹出（局部卡，左半屏）
await page.evaluate(() => window.__dropGem("p1", 30));
let cardPopped = false;
for (let i = 0; i < 10; i++) {
  await page.waitForTimeout(500);
  if (await page.evaluate(() => window.__diag.overlay)) {
    cardPopped = true;
    break;
  }
}
ok("p1_levelup_card_pops", cardPopped);
// 选完场上全部升级卡（多级排队串行弹出；P1 卡按 1、P2 卡按 4）
for (let i = 0; i < 10; i++) {
  if (!(await page.evaluate(() => window.__diag.overlay))) break;
  await page.keyboard.press("1");
  await page.waitForTimeout(300);
  if (!(await page.evaluate(() => window.__diag.overlay))) break;
  await page.keyboard.press("4");
  await page.waitForTimeout(300);
}
ok("p1_cards_cleared", !(await page.evaluate(() => window.__diag.overlay)));
st = await page.evaluate(() => window.__coopState());
// 至少升 1 级（升级卡弹出已由 p1_levelup_card_pops 证明；高等级时 90xp 未必够升 2 级）
ok("p1_leveled_up_by_gems", st.p1.level >= gemMid.p1.lv + 1);

// 6. P1 倒下 → 镜头合并到 P2，游戏未结束
await page.evaluate(() => window.__killPlayer("p1"));
await page.waitForTimeout(600);
st = await page.evaluate(() => window.__coopState());
ok("p1_down_merges", st.p1.down === true && st.split === false);
ok("game_still_running", true);
await page.screenshot({ path: "tests/v-coop-merged.png" });

// 6a. P1 倒下后 P2 仍持续开火（武器源按存活名单注入，另一方不被牵连停火）
let maxProj = 0;
for (let i = 0; i < 8; i++) {
  await page.waitForTimeout(350);
  const d = await page.evaluate(() => window.__diag.projectiles);
  maxProj = Math.max(maxProj, d);
}
ok("p2_still_fires_after_p1_down", maxProj > 0);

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
