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

// 进化线预期（固化产品规则）：武器 + 满级被动 → 进化武器
const EVO = {
  arcaneBolt: { passive: "haste", evo: "voidLance" },
  orbitingWard: { passive: "area", evo: "celestialOrbit" },
  chainLightning: { passive: "might", evo: "tempest" },
  flameNova: { passive: "cooldown", evo: "inferno" },
  throwingKnife: { passive: "haste", evo: "thousandBlades" },
};
const ALL_WEAPONS = Object.keys(EVO);
const ALL_PASSIVES = ["might", "haste", "armor", "magnet", "vitality", "greed", "cooldown", "area"];

const r = await page.evaluate((spec) => {
  const state = window.__state();
  const report = { checks: {}, asserts: [] };
  const ok = (name, cond) => {
    report.checks[name] = !!cond;
    if (!cond) report.asserts.push(name);
  };

  // 1. 初始状态：1 把起始武器、无被动、1 级
  ok("init_weapon", state.weapons.size === 1 && state.weapons.has("arcaneBolt"));
  ok("init_passive", state.passives.size === 0);
  ok("init_level", state.level === 1);

  // 2. 经验升级
  const lvlBefore = state.level;
  const ups = state.grantXp(99999);
  ok("xp_grant_levels", ups > 0 && state.level > lvlBefore);

  // 3. 常规三选一合法
  const normal = state.rollChoices(3);
  ok("normal_three", normal.length === 3 && normal.every((c) => typeof c.id === "string"));

  // 4. 五条进化线：手动构造满级前置 → 必出进化卡 → apply 正确替换 → 后续升级不崩
  const evoRows = [];
  for (const [wid, cfg] of Object.entries(spec.EVO)) {
    state.weapons.clear();
    state.passives.clear();
    state.weapons.set(wid, { id: wid, level: 8, evolved: false });
    state.passives.set(cfg.passive, { id: cfg.passive, level: 5 });
    const choices = state.rollChoices(3);
    const evoCard = choices.find((c) => c.id === `evo_${cfg.evo}`);
    const guaranteed = !!evoCard;
    if (evoCard) evoCard.apply();
    const replaced = state.weapons.has(cfg.evo) && !state.weapons.has(wid);
    // 进化后连续抽卡，回归脆弱短路：不得抛错、不得再出该武器进化
    let noThrow = true;
    let noDup = true;
    try {
      for (let i = 0; i < 10; i++) {
        const more = state.rollChoices(3);
        if (more.some((c) => c.id === `evo_${cfg.evo}`)) noDup = false;
      }
    } catch (e) {
      noThrow = false;
    }
    evoRows.push({ wid, evo: cfg.evo, guaranteed, replaced, noThrow, noDup });
    ok(`evo_${wid}`, guaranteed && replaced && noThrow && noDup);
  }
  report.evoRows = evoRows;

  // 5. 武器槽上限：满 5 把后不再出现新武器选项
  state.weapons.clear();
  state.passives.clear();
  spec.ALL_WEAPONS.forEach((id, i) =>
    state.weapons.set(id, { id, level: 1 + (i % 7), evolved: false }),
  );
  const fullW = state.rollChoices(3);
  ok("weapon_slot_cap", !fullW.some((c) => c.id.startsWith("new_")));

  // 6. 被动槽上限：满 5 个后不再出现新被动选项
  state.weapons.clear();
  state.passives.clear();
  spec.ALL_PASSIVES.slice(0, 5).forEach((id) =>
    state.passives.set(id, { id, level: 1 }),
  );
  const fullP = state.rollChoices(3);
  ok("passive_slot_cap", !fullP.some((c) => c.id.startsWith("newp_")));

  // 7. 全满终局：5 把已进化武器 + 5 个满级被动 → 升级池为空但不崩
  state.weapons.clear();
  state.passives.clear();
  Object.values(spec.EVO).forEach((cfg) =>
    state.weapons.set(cfg.evo, { id: cfg.evo, level: 1, evolved: true }),
  );
  spec.ALL_PASSIVES.slice(0, 5).forEach((id) =>
    state.passives.set(id, { id, level: 5 }),
  );
  let emptyOk = true;
  try {
    const empty = state.rollChoices(3);
    emptyOk = Array.isArray(empty);
  } catch (e) {
    emptyOk = false;
  }
  ok("endgame_empty_pool", emptyOk);

  // 8. recomputeStats：残血加生命被动后上限提升、血量按比例保留且不低于 1
  state.weapons.clear();
  state.passives.clear();
  state.stats.hp = 10;
  const maxBefore = state.stats.maxHp;
  state.passives.set("vitality", { id: "vitality", level: 5 });
  state.recomputeStats();
  ok(
    "recompute_stats",
    state.stats.maxHp > maxBefore && state.stats.hp >= 1 && state.stats.hp <= state.stats.maxHp,
  );

  return report;
}, { EVO, ALL_WEAPONS, ALL_PASSIVES });

console.log("进化线明细:");
console.log(JSON.stringify(r.evoRows, null, 2));
console.log("\n断言结果:");
console.log(JSON.stringify(r.checks, null, 2));
console.log("\n失败项:", r.asserts.length ? r.asserts : "无");
console.log("控制台错误:", errors.length ? errors : "无");

await browser.close();
const logicOk = r.asserts.length === 0 && errors.length === 0;
if (!logicOk) process.exit(1);
console.log("RUNSTATE 逻辑测试通过");
