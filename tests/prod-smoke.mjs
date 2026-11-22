/**
 * 生产包冒烟：启动 vite preview 加载 dist/，验证：
 * 1) 页面与 canvas 正常、无控制台错误；2) DEV 测试钩子已从生产构建移除；
 * 3) 字体走自托管 /fonts 而非外网。脚本自行管理服务器进程。
 */
import { spawn } from "node:child_process";
import { chromium } from "playwright";

import { BROWSER_PATH } from "./_goto.mjs";
const CHROME = BROWSER_PATH;
const PORT = 4178;
const URL = `http://localhost:${PORT}/`;

const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
const server = spawn(
  npmCmd,
  ["run", "preview", "--", "--port", String(PORT), "--strictPort"],
  { shell: process.platform === "win32" },
);

const waitFor = async (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 30; i++) {
  try {
    const res = await fetch(URL);
    if (res.ok) break;
  } catch {
    /* 等待服务器就绪 */
  }
  await waitFor(500);
}

let exitCode = 0;
try {
  const browser = await chromium.launch({ headless: true, executablePath: CHROME });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errors = [];
  const externalFonts = [];
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("pageerror", (e) => errors.push("PAGEERROR: " + e));
  page.on("request", (req) => {
    const u = req.url();
    if (u.includes("fonts.googleapis") || u.includes("fonts.gstatic")) externalFonts.push(u);
  });

  await page.goto(URL, { waitUntil: "load", timeout: 20000 });
  await waitForTimeout(2500);

  const canvas = await page.$("canvas");
  const devHooksStripped = await page.evaluate(
    () =>
      window.__diag === undefined &&
      window.__state === undefined &&
      window.__spawnBoss === undefined,
  );
  const fontOk = await page.evaluate(async () => {
    const r = await fetch("/fonts/zcool-kuaile-subset.woff2");
    return r.ok && (await r.arrayBuffer()).byteLength > 1000;
  });

  const result = {
    hasCanvas: !!canvas,
    devHooksStripped,
    selfHostedFont: fontOk,
    noExternalFontRequests: externalFonts.length === 0,
    errors: errors.length ? errors : "无",
  };
  console.log(JSON.stringify(result, null, 2));
  await browser.close();
  const ok =
    result.hasCanvas &&
    result.devHooksStripped &&
    result.selfHostedFont &&
    result.noExternalFontRequests &&
    errors.length === 0;
  if (!ok) exitCode = 1;
} finally {
  server.kill();
}

function waitForTimeout(ms) {
  return new Promise((r) => setTimeout(r, ms));
}
process.exit(exitCode);
