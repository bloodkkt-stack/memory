// 브라우저 E2E 테스트. 실제 Claude API 대신 테스트용 가짜 서버(mock-anthropic.mjs)를 사용한다.
// 실행: npm run build && npm run test:e2e   (playwright 와 chromium 이 필요)
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { startMock } from "./mock-anthropic.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.join(here, ".artifacts");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const MOCK = 4310;
const results = [];
let failed = 0;
let currentPage = null;
async function step(name, fn) {
  try {
    await fn();
    results.push(`  ✓ ${name}`);
  } catch (e) {
    failed++;
    results.push(`  ✗ ${name}\n      ${String(e.message).split("\n").slice(0, 4).join("\n      ")}`);
  }
  console.log(results.at(-1));
  if (results.at(-1).includes("✗") && currentPage) await currentPage.screenshot({ path: path.join(out, `fail-${results.length}.png`), fullPage: true }).catch(() => {});
}
const assert = (cond, msg) => { if (!cond) throw new Error(msg); };
const eq = (a, b, msg) => assert(a === b, `${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

function startApp(port, env) {
  const clean = { ...process.env };
  for (const k of Object.keys(clean)) if (/^(ANTHROPIC_|APP_PASSWORD|RATE_LIMIT)/.test(k)) delete clean[k];
  const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "-p", String(port)], {
    cwd: root,
    env: { ...clean, ANTHROPIC_BASE_URL: `http://127.0.0.1:${MOCK}`, NODE_ENV: "production", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  return { child, log: () => log, url: `http://127.0.0.1:${port}` };
}
async function waitFor(url) {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(url + "/api/status")).ok) return; } catch { /* 아직 시작 전 */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`server did not start: ${url}`);
}
const noScroll = async (page, where) => {
  const [sw, cw] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  assert(sw <= cw, `${where}: 가로 스크롤 발생 (${sw} > ${cw})`);
};

const mock = await startMock(MOCK);
const app = startApp(4320, { ANTHROPIC_API_KEY: "sk-ant-api03-test-not-a-real-key" });
const noKey = startApp(4321, {});
const locked = startApp(4322, { ANTHROPIC_API_KEY: "sk-ant-api03-test-not-a-real-key", APP_PASSWORD: "open-sesame" });
const browser = await chromium.launch();

try {
  await Promise.all([waitFor(app.url), waitFor(noKey.url), waitFor(locked.url)]);

  // 가짜 신문 지면을 1200만 화소(3024x4032) 사진으로 만든다.
  const sample = path.join(out, "sample-newspaper.png");
  {
    const ctx = await browser.newContext({ viewport: { width: 1512, height: 2016 }, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    await p.goto(pathToFileURL(path.join(here, "sample-page.html")).href);
    await p.screenshot({ path: sample });
    await ctx.close();
  }

  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true, locale: "ko-KR", permissions: ["clipboard-read", "clipboard-write"] });
  ctx.setDefaultTimeout(Number(process.env.E2E_TIMEOUT) || 10000);
  const page = await ctx.newPage();
  currentPage = page;
  const pageErrors = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("dialog", (d) => d.accept());
  const shot = (name) => page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  let articleUrl = "";

  console.log("\n[1] 기본 흐름 (모바일 390px)");
  await step("홈 화면이 열리고 API 키 경고가 없다", async () => {
    await page.goto(app.url);
    await page.getByRole("button", { name: "카메라 촬영" }).waitFor();
    await page.getByText("학습한 기사").waitFor();
    eq(await page.getByText("Claude API 키가 설정되지 않았습니다").count(), 0, "키 경고");
    await noScroll(page, "홈");
    await shot("01-home");
  });
  await step("사진을 올리면 미리보기가 보인다", async () => {
    await page.getByTestId("gallery-input").setInputFiles(sample);
    await page.waitForURL("**/new");
    await page.getByAltText("신문 사진 1 미리보기").waitFor();
  });
  await step("회전하면 가로·세로가 바뀌고, 다시 돌리면 원래대로 된다", async () => {
    const dims = () => page.getByAltText("신문 사진 1 미리보기").evaluate((img) => img.decode().then(() => [img.naturalWidth, img.naturalHeight]));
    const before = await dims();
    assert(before[1] > before[0], `세로 사진이어야 함: ${before}`);
    await page.getByRole("button", { name: "사진 1 회전" }).click();
    await page.waitForFunction(() => { const i = document.querySelector(".thumb img"); return i && i.complete && i.naturalWidth > i.naturalHeight; });
    for (let k = 0; k < 3; k++) {
      const src = await page.getByAltText("신문 사진 1 미리보기").getAttribute("src");
      await page.getByRole("button", { name: "사진 1 회전" }).click();
      await page.waitForFunction((s) => { const i = document.querySelector(".thumb img"); return i && i.src !== s && i.complete && i.naturalWidth > 0; }, src);
    }
    const after = await dims();
    eq(after.join("x"), before.join("x"), "4번 회전 후 크기");
  });
  await step("자르기 화면이 열리고 취소할 수 있다", async () => {
    await page.getByRole("button", { name: "사진 1 자르기" }).click();
    await page.getByRole("dialog", { name: "사진 자르기" }).waitFor();
    await shot("02-crop");
    await page.getByRole("button", { name: "취소" }).click();
    eq(await page.getByRole("dialog").count(), 0, "대화상자");
  });
  await step("비용 안내가 보이고, 기사 찾기에서 기사 2개가 나온다", async () => {
    await page.getByText("API 사용 요금이 발생합니다").waitFor();
    await page.getByRole("button", { name: "사진에서 기사 찾기" }).click();
    await page.getByRole("radio").first().waitFor();
    eq(await page.getByRole("radio").count(), 2, "찾은 기사 수");
    await page.getByText("오른쪽 기사는 사진 가장자리에서 잘렸습니다").waitFor();
    await noScroll(page, "기사 선택");
    await shot("03-select");
  });
  await step("기사 찾기 요청: 전체 사진 1장, 구조화 출력, 서버의 키 사용", async () => {
    const r = mock.state.requests.at(-1);
    eq(r.kind, "detect", "종류");
    eq(r.images, 1, "이미지 수");
    eq(r.apiKey, "sk-ant-api03-test-not-a-real-key", "API 키");
    eq(r.hasFormat, true, "json_schema");
    eq(r.model, "claude-opus-5-5", "기본 모델");
    eq(r.stream, true, "스트리밍");
    eq(r.cached, "ephemeral", "시스템 프롬프트 캐시");
    eq(r.fallbacks, "default", "fallbacks");
    assert(String(r.beta).includes("server-side-fallback-2026-07-01"), `beta 헤더: ${r.beta}`);
  });
  await step("일부만 찍힌 기사를 고르면 누락 안내가 나온다", async () => {
    await page.getByRole("radio").nth(1).click();
    await page.getByText("이 기사는 사진에 일부만 담겼습니다").waitFor();
    await page.getByRole("radio").first().click();
    eq(await page.getByText("이 기사는 사진에 일부만 담겼습니다").count(), 0, "안내");
  });
  await step("선택한 기사를 분석하면 결과 화면으로 이동한다", async () => {
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.waitForURL("**/article?id=*");
    articleUrl = page.url();
    await page.locator("#headline").getByText("Port city chafes at new shipping rules").waitFor();
  });
  await step("분석 요청: 전체 + 확대 조각 4장, 선택한 기사만 지정, 5MB 이하", async () => {
    const r = mock.state.requests.at(-1);
    eq(r.kind, "analyze", "종류");
    eq(r.images, 5, "이미지 수(전체 1 + 조각 4)");
    assert(r.imageBytes.every((b) => b < 5 * 1024 * 1024), `이미지 크기: ${r.imageBytes}`);
    assert(r.texts.some((t) => t.includes("사진 1 확대 조각: 왼쪽 위")), `라벨: ${r.texts.slice(0, 5)}`);
    assert(r.texts.at(-1).includes("<headline>Port city chafes at new shipping rules</headline>"), "선택한 제목 전달");
    assert(!r.texts.at(-1).includes("Solar"), "다른 기사는 전달하지 않음");
    eq(r.effort, "high", "effort");
  });
  await step("제목 바로 아래 번역과 어휘, 본문 문장 아래 번역·어휘·문법·해설이 표시된다", async () => {
    const order = await page.locator("#headline").evaluate((el) => [...el.children].map((c) => c.className));
    eq(order.slice(1, 4).join(","), "en h,ko h,exprs", "대제목 섹션 순서");
    await page.locator("#headline").getByText("~에 불만을 느끼다, 못마땅해하다").waitFor();
    const first = page.locator("#body .sub").first();
    const kids = await first.evaluate((el) => [...el.children].map((c) => c.className));
    eq(kids.slice(1, 3).join(","), "orig,exprs", "본문 문장 → 어휘 순서");
    await first.locator(".orig .ko").getByText("부둣가 상점 주인들").waitFor();
    await first.getByText("발췌").waitFor();
    await first.getByText("관계절 who have long relied").waitFor();
    await page.locator("#sub").getByText("at the expense of").first().waitFor();
    await page.locator("#photo").getByText("AI 해석").waitFor();
    await page.locator("#issues").getByText("익명 관계자 증언").waitFor();
    await page.locator("#examples").getByText("AI 가 만든 예문").waitFor();
  });
  await step("누락 경고와 '검증하지 않음' 안내가 표시된다", async () => {
    await page.getByTestId("warnings").getByText("[기사 일부 누락]").waitFor();
    await page.getByText("외부 사실 검증은 하지 않았습니다").first().waitFor();
    await page.getByText("기사 일부 누락").first().waitFor();
  });
  await step("결과 화면에 가로 스크롤이 없다", async () => {
    await noScroll(page, "결과");
    await shot("04-article");
  });
  await step("원본 사진을 펼쳐 볼 수 있다", async () => {
    await page.getByText("원본 사진 1장").click();
    await page.getByAltText("원본 신문 사진 1").waitFor();
    await page.getByText("원본 사진 1장").click();
  });

  console.log("[2] 저장·질문·내보내기");
  await step("새로고침해도 기사가 유지되고 API 를 다시 호출하지 않는다", async () => {
    const n = mock.state.requests.length;
    await page.reload();
    await page.locator("#headline").getByText("Port city chafes at new shipping rules").waitFor();
    eq(mock.state.requests.length, n, "API 호출 수");
  });
  await step("단어 하나를 질문하면 기사 문맥과 함께 전송되고 답이 표시된다", async () => {
    await page.getByLabel("질문 입력").fill("chafe at");
    await page.getByRole("button", { name: "질문", exact: true }).click();
    await page.locator(".bubble.assistant").getByText("불만을 느끼다").waitFor();
    await page.getByRole("button", { name: "질문", exact: true }).waitFor();
    const r = mock.state.requests.at(-1);
    eq(r.kind, "ask", "종류");
    eq(r.images, 0, "질문에는 사진을 다시 보내지 않음");
    assert(r.system.includes("<article>") && r.system.includes("Port city chafes at new shipping rules"), "기사 문맥 포함");
    eq(r.messages, 1, "첫 질문 메시지 수");
  });
  await step("두 번째 질문에는 이전 질문·답변이 함께 간다", async () => {
    await page.getByLabel("질문 입력").fill("dwindle 과 decrease 차이는?");
    await page.getByLabel("질문 입력").press("Enter");
    await page.locator(".bubble.assistant").nth(1).waitFor();
    await page.getByRole("button", { name: "질문", exact: true }).waitFor();
    eq(mock.state.requests.at(-1).messages, 3, "메시지 수");
  });
  await step("질문 기록이 새로고침 후에도 남는다", async () => {
    await page.reload();
    await page.locator(".bubble.user").getByText("chafe at", { exact: true }).waitFor();
    eq(await page.locator(".bubble").count(), 4, "말풍선 수");
  });
  await step("Markdown 내보내기: 한국어·영어가 깨지지 않는다", async () => {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "MD 내보내기" }).click()]);
    assert(dl.suggestedFilename().endsWith("Port city chafes at new shipping rules.md"), dl.suggestedFilename());
    const md = readFileSync(await dl.path(), "utf8");
    for (const s of ["# Port city chafes at new shipping rules", "새 해운 규정에 불만을 품은 항구 도시", "## 7. 주요 단어", "| dwindle | 동사 | 점점 줄어들다 |", "**Q.** chafe at", "“".length ? "\"Cleaner air is not optional,\"" : ""])
      assert(md.includes(s), `MD 에 없음: ${s}`);
    assert(!md.includes("\uFFFD"), "깨진 문자");
  });
  await step("전체 결과 복사", async () => {
    await page.getByRole("button", { name: "복사", exact: true }).click();
    await page.getByText("전체 결과를 복사했습니다").waitFor();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert(clip.startsWith("# Port city chafes at new shipping rules"), "클립보드 내용");
  });
  await step("기사 내 검색: 일치하는 곳이 강조된다", async () => {
    await page.getByRole("button", { name: "검색", exact: true }).click();
    await page.getByLabel("기사 내 검색").fill("dwindle");
    await page.waitForFunction(() => document.querySelectorAll("mark").length >= 4);
    await page.getByText(/^\d+건$/).waitFor();
    await page.getByLabel("기사 내 검색").fill("상인");
    await page.waitForFunction(() => [...document.querySelectorAll("mark")].some((m) => m.textContent === "상인"));
    await page.getByRole("button", { name: "검색", exact: true }).click();
    eq(await page.locator("mark").count(), 0, "검색 닫으면 강조 해제");
  });
  await step("글자 크기 조절", async () => {
    const size = () => page.evaluate(() => parseFloat(getComputedStyle(document.body).fontSize));
    const a = await size();
    await page.getByRole("button", { name: "글자 크게" }).click();
    const b = await size();
    assert(b > a, `글자 크기 ${a} → ${b}`);
    await noScroll(page, "큰 글자 결과");
    await page.getByRole("button", { name: "글자 작게" }).click();
  });
  await step("즐겨찾기와 제목·분류·메모 수정", async () => {
    await page.getByRole("button", { name: "즐겨찾기" }).click();
    await page.getByRole("button", { name: "수정" }).click();
    await page.getByRole("dialog").locator("input").fill("항구 도시 규제 기사");
    await page.getByRole("dialog").locator("select").selectOption("사회");
    await page.getByRole("dialog").locator("textarea").fill("다음 주 스터디에서 다룰 것");
    await page.getByRole("button", { name: "저장" }).click();
    await page.getByRole("heading", { name: "항구 도시 규제 기사" }).waitFor();
    await page.getByText("다음 주 스터디에서 다룰 것").waitFor();
  });

  console.log("[3] 보관함·단어장·설정");
  await step("보관함: 검색, 분류, 즐겨찾기 필터", async () => {
    await page.goto(app.url + "/library");
    await page.getByText("항구 도시 규제 기사").waitFor();
    await page.getByText("일부 누락").waitFor();
    await page.getByLabel("기사 검색").fill("없는검색어xyz");
    await page.getByText("조건에 맞는 기사가 없습니다").waitFor();
    await page.getByLabel("기사 검색").fill("commissioner");
    await page.getByText("항구 도시 규제 기사").waitFor();
    await page.getByLabel("기사 검색").fill("");
    eq(await page.getByLabel("분류").locator("option").allTextContents().then((o) => o.join(",")), "모든 분류,사회", "분류 목록");
    await page.getByRole("button", { name: "즐겨찾기만" }).click();
    await page.getByText("항구 도시 규제 기사").waitFor();
    await noScroll(page, "보관함");
    await shot("05-library");
  });
  await step("단어장: 단어 7개, 검색, 뜻 가리기, 학습 완료, 즐겨찾기", async () => {
    await page.goto(app.url + "/vocab");
    await page.getByText("전체 7개 · 학습 완료 0개").waitFor();
    await page.getByLabel("뜻 가리고 복습하기").check();
    eq(await page.getByRole("button", { name: "뜻 보기" }).count(), 7, "가려진 뜻");
    eq(await page.getByText("점점 줄어들다").count(), 0, "뜻이 보이지 않아야 함");
    await shot("06-vocab-hidden");
    await page.locator(".word", { hasText: "dwindle" }).getByRole("button", { name: "뜻 보기" }).click();
    await page.getByText("점점 줄어들다").waitFor();
    await page.getByLabel("뜻 가리고 복습하기").uncheck();
    await page.locator(".word", { hasText: "dwindle" }).getByLabel("학습 완료").click();
    await page.getByText("전체 7개 · 학습 완료 1개").waitFor();
    await page.getByRole("button", { name: "dwindle 즐겨찾기" }).click();
    await page.locator(".word .icon-btn.on").waitFor();
    await page.getByLabel("보기").selectOption("fav");
    eq(await page.locator(".word").count(), 1, "즐겨찾기 필터");
    await page.getByLabel("보기").selectOption("all");
    await page.getByLabel("단어 검색").fill("희생");
    eq(await page.locator(".word").count(), 1, "뜻 검색");
    await page.getByLabel("단어 검색").fill("");
    await page.getByLabel("기사 선택").selectOption({ index: 1 });
    eq(await page.locator(".word").count(), 7, "기사별 보기");
    await noScroll(page, "단어장");
  });
  await step("단어 CSV 내보내기: BOM 과 한국어", async () => {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "CSV 내보내기" }).click()]);
    const buf = readFileSync(await dl.path());
    eq(buf.subarray(0, 3).toString("hex"), "efbbbf", "UTF-8 BOM");
    const csv = buf.toString("utf8");
    assert(csv.includes('"dwindle","단어","동사","점점 줄어들다"'), "CSV 행");
    assert(csv.includes('"항구 도시 규제 기사","Y","Y"'), "기사 제목·즐겨찾기·학습 완료");
    eq(csv.trim().split("\r\n").length, 8, "행 수");
  });
  await step("새로고침 후에도 단어 상태가 유지된다", async () => {
    await page.reload();
    await page.getByText("전체 7개 · 학습 완료 1개").waitFor();
  });
  await step("다크 모드가 적용되고 새로고침 후에도 유지된다", async () => {
    await page.goto(app.url + "/settings");
    await page.getByRole("radio", { name: "다크 모드" }).click();
    eq(await page.evaluate(() => document.documentElement.dataset.theme), "dark", "테마");
    await page.goto(articleUrl);
    await page.locator("#headline").waitFor();
    eq(await page.evaluate(() => document.documentElement.dataset.theme), "dark", "새 화면에서도 다크");
    const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    eq(bg, "rgb(20, 22, 26)", "배경색");
    await shot("07-article-dark");
    await page.goto(app.url + "/settings");
    await page.getByRole("radio", { name: "밝게" }).click();
    await noScroll(page, "설정");
    await shot("08-settings");
  });
  let backupPath = "";
  await step("백업 → 전체 삭제 → 복원", async () => {
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "전체 백업 (사진 포함)" }).click()]);
    backupPath = path.join(out, "backup.json");
    await dl.saveAs(backupPath);
    const b = JSON.parse(readFileSync(backupPath, "utf8"));
    eq(`${b.articles.length}/${b.words.length}/${b.images.length}`, "1/7/1", "백업 내용");
    await page.getByRole("button", { name: "모든 학습 기록 삭제" }).click();
    await page.getByText("기사 0개, 단어 0개").waitFor();
    await page.getByLabel("백업 파일 선택").setInputFiles(backupPath);
    await page.getByText("기사 1개, 단어 7개").waitFor();
    await page.goto(articleUrl);
    await page.locator("#headline .en").getByText("Port city chafes").waitFor();
    eq(await page.locator(".bubble").count(), 4, "질문 기록 복원");
    await page.getByText("원본 사진 1장").waitFor();
  });
  await step("잘못된 백업 파일은 거부한다", async () => {
    await page.goto(app.url + "/settings");
    await page.getByLabel("백업 파일 선택").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"app":"other"}') });
    await page.getByText("이 앱의 백업 파일이 아닙니다").waitFor();
  });

  console.log("[4] 오류 처리");
  const toSelect = async () => {
    await page.goto(app.url);
    await page.getByTestId("gallery-input").setInputFiles(sample);
    await page.waitForURL("**/new");
    await page.getByRole("button", { name: "사진에서 기사 찾기" }).click();
    await page.getByRole("radio").first().waitFor();
  };
  await step("형식이 틀린 응답은 한 번 재시도해서 성공한다", async () => {
    await toSelect();
    mock.state.mode = "invalid_once";
    const n = mock.state.requests.length;
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.waitForURL("**/article?id=*");
    eq(mock.state.requests.length - n, 2, "요청 수(실패 1 + 재시도 1)");
  });
  await step("형식이 계속 틀리면 오류와 재시도 버튼을 보여 주고, 가짜 결과를 저장하지 않는다", async () => {
    await toSelect();
    mock.state.mode = "invalid";
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.getByRole("alert").getByText("AI 응답이 정해진 형식과 맞지 않았습니다").waitFor();
    await shot("09-error");
    mock.state.mode = "ok";
    await page.getByRole("button", { name: "다시 시도" }).click();
    await page.waitForURL("**/article?id=*");
    await page.goto(app.url + "/library");
    await page.getByText("3개", { exact: true }).waitFor();
  });
  await step("API 가 요청을 거부(400)하면 안내를 보여 준다", async () => {
    await toSelect();
    mock.state.mode = "bad_request";
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.getByRole("alert").getByText("Claude API 가 요청을 받아들이지 않았습니다").waitFor();
    await page.getByRole("button", { name: "돌아가기" }).click();
    await page.getByRole("button", { name: "이 기사 분석하기" }).waitFor();
  });
  await step("잘못된 API 키(401)와 AI 거절(refusal)을 구분해 안내한다", async () => {
    mock.state.mode = "auth";
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.getByRole("alert").getByText("Claude API 키가 올바르지 않습니다").waitFor();
    await page.getByRole("button", { name: "돌아가기" }).click();
    mock.state.mode = "refusal";
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.getByRole("alert").getByText("안전 정책상").waitFor();
    await page.getByRole("button", { name: "돌아가기" }).click();
  });
  await step("사진에서 기사를 찾지 못하면 저장하지 않고 알려 준다", async () => {
    mock.state.mode = "not_found";
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.getByRole("alert").getByText("사진에서 지정된 기사를 찾을 수 없습니다").waitFor();
    await page.getByRole("button", { name: "돌아가기" }).click();
  });
  await step("바로 분석: 기사 찾기를 건너뛰고 한 번의 요청으로 저장까지 된다 (빠른 분석 옵션 포함)", async () => {
    mock.state.mode = "ok";
    await page.goto(app.url + "/new");
    await page.getByLabel("빠른 분석").check();
    const n = mock.state.requests.length;
    await page.getByRole("button", { name: "바로 분석" }).click();
    await page.waitForURL("**/article?id=*");
    await page.locator("#headline .en").getByText("Port city chafes").waitFor();
    eq(mock.state.requests.length - n, 1, "API 호출 수");
    const r = mock.state.requests.at(-1);
    eq(r.kind, "analyze", "종류");
    eq(r.effort, "medium", "빠른 분석 effort");
    assert(r.texts.at(-1).includes("가장 크게, 중심에 찍힌 기사 하나만"), "바로 분석 지시");
    await page.goto(app.url);
    await page.getByTestId("gallery-input").setInputFiles(sample);
    await page.waitForURL("**/new");
    await page.getByLabel("빠른 분석").uncheck();
    await page.getByRole("button", { name: "사진에서 기사 찾기" }).click();
    await page.getByRole("radio").first().waitFor();
    eq(mock.state.requests.at(-1).effort, "low", "기사 찾기 effort");
  });
  await step("분석 중 취소할 수 있다", async () => {
    mock.state.mode = "slow";
    await page.getByRole("button", { name: "이 기사 분석하기" }).click();
    await page.getByText(/자 작성/).waitFor();
    await shot("10-progress");
    await page.getByRole("button", { name: "취소" }).click();
    await page.getByRole("button", { name: "이 기사 분석하기" }).waitFor();
    mock.state.mode = "ok";
  });
  await step("질문 실패 시 질문을 입력창에 되돌리고 기록에 남기지 않는다", async () => {
    await page.goto(articleUrl);
    await page.locator("#qa").waitFor();
    mock.state.mode = "bad_request";
    await page.getByLabel("질문 입력").fill("make waves");
    await page.getByRole("button", { name: "질문", exact: true }).click();
    await page.locator("#qa").getByRole("alert").waitFor();
    eq(await page.getByLabel("질문 입력").inputValue(), "make waves", "입력창");
    eq(await page.locator(".bubble").count(), 4, "말풍선 수");
    mock.state.mode = "ok";
  });
  await step("사진이 아닌 파일은 거부한다", async () => {
    await page.goto(app.url + "/new");
    await page.getByTestId("gallery-input").setInputFiles({ name: "note.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is not an image") });
    await page.getByRole("alert").getByText("이 사진을 열 수 없습니다").waitFor();
  });
  await step("기사 삭제 시 단어도 함께 삭제된다", async () => {
    await page.goto(articleUrl);
    await page.getByRole("button", { name: "기사 삭제" }).click();
    await page.waitForURL("**/library");
    await page.goto(app.url + "/vocab");
    await page.getByText("전체 21개").waitFor();
  });

  console.log("[5] 서버 보안·설정");
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64)]);
  const post = (base, route, { file = jpeg, headers = {}, fields = {} } = {}) => {
    const fd = new FormData();
    fd.append("image", new Blob([file]), "a.jpg");
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fetch(base + route, { method: "POST", body: fd, headers });
  };
  await step("API 키가 없으면 설정 안내를 보여 주고 버튼을 막는다", async () => {
    const p2 = await ctx.newPage();
    await p2.goto(noKey.url);
    await p2.getByText("Claude API 키가 설정되지 않았습니다").waitFor();
    await p2.getByText("ANTHROPIC_API_KEY=").waitFor();
    await p2.screenshot({ path: path.join(out, "11-no-key.png"), fullPage: true });
    await p2.getByTestId("gallery-input").setInputFiles(sample);
    await p2.waitForURL("**/new");
    await p2.getByRole("button", { name: "사진에서 기사 찾기" }).waitFor();
    assert(await p2.getByRole("button", { name: "사진에서 기사 찾기" }).isDisabled(), "버튼이 비활성이어야 함");
    await p2.close();
  });
  await step("API 키가 없으면 서버가 503 을 돌려주고 Claude 를 호출하지 않는다", async () => {
    const n = mock.state.requests.length;
    const res = await post(noKey.url, "/api/detect");
    eq(res.status, 503, "상태 코드");
    eq((await res.json()).code, "no_api_key", "코드");
    eq(mock.state.requests.length, n, "가짜 API 호출 수");
  });
  await step("응답과 페이지에 API 키가 노출되지 않는다", async () => {
    const status = await (await fetch(app.url + "/api/status")).text();
    assert(!status.includes("sk-ant-api03-test-not-a-real-key"), "/api/status");
    const html = await (await fetch(app.url + "/settings")).text();
    assert(!html.includes("sk-ant-api03-test-not-a-real-key"), "HTML");
    assert(!app.log().includes("sk-ant-api03-test-not-a-real-key"), "서버 로그");
  });
  await step("이미지가 아닌 업로드(415), 제목 없는 분석(400), 다른 출처(403)를 거부한다", async () => {
    eq((await post(app.url, "/api/detect", { file: Buffer.from("<html>not image</html>") })).status, 415, "형식 검사");
    eq((await post(app.url, "/api/detect", { headers: { Origin: "https://evil.example" } })).status, 403, "출처 검사");
    const big = Buffer.concat([jpeg, Buffer.alloc(5 * 1024 * 1024 + 10)]);
    eq((await post(app.url, "/api/detect", { file: big })).status, 413, "용량 제한");
    const bad = await fetch(app.url + "/api/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: "x" }) });
    eq(bad.status, 400, "질문 형식 검사");
  });
  await step("비밀번호가 설정되면 로그인 전에는 AI API 를 쓸 수 없다", async () => {
    const n = mock.state.requests.length;
    eq((await post(locked.url, "/api/detect")).status, 401, "로그인 전");
    eq(mock.state.requests.length, n, "가짜 API 호출 수");
    const wrong = await fetch(locked.url + "/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: "nope" }) });
    eq(wrong.status, 401, "틀린 비밀번호");
    eq((await post(locked.url, "/api/detect", { headers: { Cookie: "nea_session=forged" } })).status, 401, "위조 쿠키");
  });
  await step("화면에서 로그인하면 분석 버튼이 켜지고, 쿠키는 HttpOnly 다", async () => {
    const c3 = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p3 = await c3.newPage();
    await p3.goto(locked.url);
    await p3.getByText("로그인이 필요합니다").waitFor();
    await p3.getByLabel("앱 비밀번호").fill("open-sesame");
    await p3.getByRole("button", { name: "로그인" }).click();
    await p3.getByText("로그인이 필요합니다").waitFor({ state: "detached" });
    const cookie = (await c3.cookies()).find((c) => c.name === "nea_session");
    assert(cookie?.httpOnly && cookie.sameSite === "Lax", "쿠키 속성");
    const st = await p3.evaluate(() => fetch("/api/status").then((r) => r.json()));
    eq(st.authed, true, "로그인 상태");
    await c3.close();
  });
  await step("공개 배포 모드(REQUIRE_PASSWORD=1)에서 비밀번호가 없으면 AI 호출을 막는다", async () => {
    const open = startApp(4324, { ANTHROPIC_API_KEY: "sk-ant-api03-test-not-a-real-key", REQUIRE_PASSWORD: "1" });
    try {
      await waitFor(open.url);
      const n = mock.state.requests.length;
      const res = await post(open.url, "/api/detect");
      eq(res.status, 503, "상태 코드");
      eq((await res.json()).code, "no_password", "코드");
      eq(mock.state.requests.length, n, "가짜 API 호출 수");
      eq((await (await fetch(open.url + "/api/status")).json()).passwordMissing, true, "상태");
    } finally {
      open.child.kill();
    }
  });
  await step("요청 수 제한(429)", async () => {
    const limited = startApp(4323, { ANTHROPIC_API_KEY: "sk-ant-api03-test-not-a-real-key", RATE_LIMIT_PER_10MIN: "2" });
    try {
      await waitFor(limited.url);
      const codes = [];
      for (let i = 0; i < 3; i++) codes.push((await post(limited.url, "/api/detect")).status);
      eq(codes.join(","), "200,200,429", "상태 코드");
    } finally {
      limited.child.kill();
    }
  });

  await step("서비스 워커 설치 후에는 오프라인에서도 저장된 기사를 볼 수 있다", async () => {
    await page.goto(app.url + "/library");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
    await page.reload();
    await page.locator(".item-title").first().waitFor();
    await page.waitForTimeout(1500); // 다른 화면의 프리페치가 캐시에 들어갈 시간
    await ctx.setOffline(true);
    try {
      await page.goto(app.url + "/library");
      await page.locator(".item-title").first().click();
      await page.locator("#headline .en").getByText("Port city chafes").waitFor();
      await page.goto(app.url + "/vocab");
      await page.getByText(/전체 \d+개/).waitFor();
    } finally {
      await ctx.setOffline(false);
    }
  });

  console.log("[6] 데스크톱");
  await step("데스크톱(1280px)에서도 결과 화면이 정상 표시된다", async () => {
    const c4 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p4 = await c4.newPage();
    await p4.goto(app.url + "/settings");
    await p4.getByLabel("백업 파일 선택").setInputFiles(backupPath);
    await p4.getByText("기사 1개, 단어 7개").waitFor();
    await p4.goto(app.url + "/library");
    await p4.getByText("항구 도시 규제 기사").click();
    await p4.locator("#vocab table thead").first().waitFor();
    assert(await p4.locator("#phrases table thead").isVisible(), "표 머리글이 보여야 함");
    await noScroll(p4, "데스크톱 결과");
    await p4.screenshot({ path: path.join(out, "12-desktop.png"), fullPage: true });
    await c4.close();
  });
  await step("브라우저 콘솔에 처리되지 않은 오류가 없다", async () => {
    eq(pageErrors.join(" | "), "", "페이지 오류");
  });
} finally {
  await browser.close();
  for (const s of [app, noKey, locked]) s.child.kill();
  mock.close();
}

console.log(`\n${results.length - failed}/${results.length} 통과\n`);
if (failed && process.env.E2E_DEBUG) console.log(app.log());
process.exit(failed ? 1 : 0);
