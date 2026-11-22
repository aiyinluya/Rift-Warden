import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const RUN_MS = 40_000;
const STRESS = process.argv.includes("--stress");

const browser = await chromium.launch({
  headless: true,
  executablePath: CHROME,
  args: ["--enable-precise-memory-info"],
});
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2000);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / 1280) * box.width,
  box.y + (gy / 720) * box.height,
];
let [sx, sy] = toScreen(640, 496);
await page.mouse.click(sx, sy);
await page.waitForTimeout(1500);

await page.evaluate(() => {
  window.__perf = { frames: [], last: performance.now() };
  window.__longTasks = [];
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        window.__longTasks.push(Math.round(e.duration * 10) / 10);
      }
    }).observe({ entryTypes: ["longtask"] });
  } catch {
    /* 不支持则忽略 */
  }
  const loop = (t) => {
    const dt = t - window.__perf.last;
    window.__perf.last = t;
    if (dt > 0 && dt < 500) window.__perf.frames.push(1000 / dt);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
});

if (STRESS) await page.evaluate(() => window.__stress?.(true));

// 内存采样曲线
const memCurve = [];
const memTimer = setInterval(async () => {
  const m = await page.evaluate(
    () => performance.memory?.usedJSHeapSize / 1048576 ?? null,
  );
  if (m) memCurve.push(Math.round(m));
}, 3000);

const start = Date.now();
const moves = ["KeyD", "KeyS", "KeyA", "KeyW"];
let mi = 0;
while (Date.now() - start < RUN_MS) {
  await page.keyboard.down(moves[mi % 4]);
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(450);
    const diag = await page.evaluate(() => window.__diag);
    if (diag?.paused) {
      // 升级卡界面：数字键 1 直接选择，避免坐标点击miss
      await page.keyboard.press("Digit1");
    }
  }
  await page.keyboard.up(moves[mi % 4]);
  mi++;
}
clearInterval(memTimer);

const report = await page.evaluate(() => {
  const f = window.__perf.frames;
  const s = [...f].sort((a, b) => a - b);
  const p = (q) => s[Math.floor(s.length * q)];
  return {
    samples: f.length,
    avgFps: Math.round((f.reduce((a, b) => a + b, 0) / f.length) * 10) / 10,
    p10: Math.round(p(0.1) * 10) / 10,
    min: Math.round(s[0] * 10) / 10,
    below50: f.filter((x) => x < 50).length,
    below30: f.filter((x) => x < 30).length,
    longTasks: window.__longTasks,
    longTaskMax: Math.max(0, ...window.__longTasks),
    diag: window.__diag,
    hud: { level: window.__hud?.level, kills: window.__hud?.kills },
  };
});

const memGrowth = memCurve.length
  ? memCurve[memCurve.length - 1] - memCurve[0]
  : 0;
console.log(
  JSON.stringify(
    { mode: STRESS ? "STRESS" : "normal", errors, memCurve, memGrowthMB: memGrowth, ...report },
    null,
    2,
  ),
);
await browser.close();
process.exit(errors.length ? 1 : 0);
