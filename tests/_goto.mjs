/**
 * 带重试的页面导航：连续启动多个无头 Chrome 时，dev server 偶发响应慢，
 * 统一在此重试，避免测试 flaky。
 */
export async function gotoPage(page, url, opts = "load") {
  const waitUntil = typeof opts === "string" ? opts : (opts.waitUntil ?? "load");
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      await page.goto(url, { waitUntil, timeout: 30000 });
      return;
    } catch (err) {
      lastErr = err;
      await page.waitForTimeout(1500);
    }
  }
  throw lastErr;
}

/**
 * 解析本机可用的 Chromium 系浏览器可执行文件：
 * 优先系统 Chrome，回退 Edge（同为 Chromium 内核，Playwright 可直接驱动）。
 */
import { existsSync } from "node:fs";

const CANDIDATES = [
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  process.env.LOCALAPPDATA + "\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
];

export const BROWSER_PATH = CANDIDATES.find((p) => existsSync(p)) ??
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
