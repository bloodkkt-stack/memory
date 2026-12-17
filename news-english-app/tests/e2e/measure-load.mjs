// 느린 모바일 네트워크(지연 300ms, 1.6Mbps)에서 재방문 시 화면이 뜨는 시간을 잰다.
// 실행: npm run build && node tests/e2e/measure-load.mjs
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const env = { ...process.env, NODE_ENV: "production" };
for (const k of Object.keys(env)) if (k.startsWith("ANTHROPIC_")) delete env[k];
const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", "4330"], { cwd: root, env, stdio: "ignore" });
const url = "http://127.0.0.1:4330";
for (let i = 0; i < 80; i++) { try { if ((await fetch(url + "/api/status")).ok) break; } catch {} await new Promise((r) => setTimeout(r, 250)); }
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 300, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 });
  const visit = async (p, text) => {
    const t = Date.now();
    await page.goto(url + p, { waitUntil: "commit" });
    await page.getByText(text).first().waitFor();
    return Date.now() - t;
  };
  const first = await visit("/", "카메라 촬영");
  await page.waitForTimeout(4000); // 서비스 워커 설치·프리페치 대기
  const runs = [];
  for (let i = 0; i < 5; i++) runs.push(await visit("/", "카메라 촬영"));
  const lib = [];
  for (let i = 0; i < 3; i++) lib.push(await visit("/library", "보관함"));
  const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
  console.log(`첫 방문 ${first}ms · 재방문(홈) 중앙값 ${med(runs)}ms [${runs}] · 재방문(보관함) 중앙값 ${med(lib)}ms`);
  await ctx.setOffline(true);
  await cdp.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  try { await page.goto(url + "/library", { timeout: 5000 }); await page.getByText("보관함").first().waitFor({ timeout: 3000 }); console.log("오프라인: 열림"); } catch { console.log("오프라인: 열리지 않음"); }
} finally {
  await browser.close();
  child.kill();
}
