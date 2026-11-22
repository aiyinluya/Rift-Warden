import { chromium } from "playwright";
import { gotoPage, BROWSER_PATH } from "./_goto.mjs";

const CHROME = BROWSER_PATH;
const browser = await chromium.launch({ headless: true, executablePath: CHROME });
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
const errors = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));

await gotoPage(page, "http://localhost:5173/", { waitUntil: "load" });
await page.waitForTimeout(2200);
const box = await (await page.$("canvas")).boundingBox();
const toScreen = (gx, gy) => [
  box.x + (gx / 1280) * box.width,
  box.y + (gy / 720) * box.height,
];

// 打开永久强化（新布局：右侧面板并排次按钮）
let [x, y] = toScreen(853, 550);
await page.mouse.click(x, y);
await page.waitForTimeout(700);
await page.screenshot({ path: "tests/v-shop.png" });

// 点击遮罩空白处关闭（左上角）
[x, y] = toScreen(30, 30);
await page.mouse.click(x, y);
await page.waitForTimeout(400);

// 打开操作说明
[x, y] = toScreen(1047, 496);
await page.mouse.click(x, y);
await page.waitForTimeout(500);
await page.screenshot({ path: "tests/v-help.png" });

console.log("菜单二级面板测试完成，错误:", errors.length ? errors : "无");
await browser.close();
process.exit(errors.length ? 1 : 0);
