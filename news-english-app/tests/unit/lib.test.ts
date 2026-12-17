import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { MAX_EDGE, MAX_VISUAL_TOKENS, fitSize, planTiles, visualTokens } from "../../src/lib/imageSize";
import { analysisToMarkdown, askContext, safeFilename, wordsToCsv } from "../../src/lib/export";
import { AnalysisSchema, DetectSchema, type Analysis, type WordRecord } from "../../src/lib/schema";
import { wordsFromAnalysis } from "../../src/lib/client/db";

const load = (name: string) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8"));
const analysis: Analysis = AnalysisSchema.parse(load("analysis.json"));

describe("이미지 크기 계산", () => {
  test("한도 안의 사진은 그대로 둔다", () => {
    expect(fitSize({ width: 1200, height: 1600 })).toEqual({ width: 1200, height: 1600 });
  });
  test.each([[4032, 3024], [3024, 4032], [8000, 1000], [2576, 2576], [5000, 5000]])("%ix%i 는 변·토큰 한도 안으로 줄인다", (width, height) => {
    const f = fitSize({ width, height });
    expect(Math.max(f.width, f.height)).toBeLessThanOrEqual(MAX_EDGE);
    expect(visualTokens(f)).toBeLessThanOrEqual(MAX_VISUAL_TOKENS);
    expect(f.width / f.height).toBeCloseTo(width / height, 1);
    // 한도를 거의 다 쓴다(불필요하게 많이 줄이지 않는다)
    expect(Math.max(f.width, f.height) === MAX_EDGE || visualTokens(f) > MAX_VISUAL_TOKENS * 0.93).toBe(true);
  });
  test("작은 사진은 나누지 않는다", () => {
    expect(planTiles({ width: 1500, height: 2000 })).toEqual([]);
  });
  test("1200만 화소 사진은 겹치는 4조각으로 원본 전체를 덮는다", () => {
    const s = { width: 3024, height: 4032 };
    const tiles = planTiles(s);
    expect(tiles).toHaveLength(4);
    expect(Math.min(...tiles.map((t) => t.x))).toBe(0);
    expect(Math.max(...tiles.map((t) => t.x + t.width))).toBe(s.width);
    expect(Math.max(...tiles.map((t) => t.y + t.height))).toBe(s.height);
    expect(tiles[0].x + tiles[0].width).toBeGreaterThan(tiles[1].x); // 겹침
    // 조각은 전체보다 덜 줄어든다 → 글자가 더 선명하다
    expect(fitSize(tiles[0]).width / tiles[0].width).toBeGreaterThan(fitSize(s).width / s.width * 1.5);
  });
});

describe("스키마", () => {
  test("구조화 출력용 JSON Schema 로 변환된다", () => {
    for (const schema of [AnalysisSchema, DetectSchema]) {
      const f = betaZodOutputFormat(schema) as unknown as { type: string; schema: unknown };
      expect(f.type).toBe("json_schema");
      expect(JSON.stringify(f.schema)).toContain('"additionalProperties":false');
    }
  });
  test("필드가 빠진 응답은 거부한다", () => {
    const { summary: _omit, ...broken } = load("analysis.json");
    expect(AnalysisSchema.safeParse(broken).success).toBe(false);
    expect(AnalysisSchema.safeParse({ ...load("analysis.json"), category: "없는 분류" }).success).toBe(false);
    expect(DetectSchema.safeParse(load("detect.json")).success).toBe(true);
  });
});

describe("Markdown 내보내기", () => {
  const md = analysisToMarkdown(analysis, { createdAt: "2026-12-17T01:00:00.000Z", memo: "", qa: [{ role: "user", content: "chafe at", at: "" }, { role: "assistant", content: "불만을 느끼다", at: "" }] });
  test("영어 원문 바로 아래에 번역과 어휘가 온다", () => {
    const lines = md.split("\n").filter(Boolean);
    const i = lines.indexOf("**Port city chafes at new shipping rules**");
    expect(i).toBeGreaterThan(0);
    expect(lines[i + 1]).toBe("새 해운 규정에 불만을 품은 항구 도시");
    expect(lines[i + 2]).toContain("`chafe at`: ~에 불만을 느끼다");
  });
  test("모든 섹션과 경고, 질문 기록을 담는다", () => {
    for (const h of ["## 1. 대제목", "## 2. 중제목", "## 3. 사진", "## 4. 기사 주요 내용", "## 5. 핵심 쟁점", "## 6. 전체 기사 요약", "## 7. 주요 단어", "## 8. 주요 구동사", "## 9. 비즈니스", "## 추가 질문", "## 인식된 원문"])
      expect(md).toContain(h);
    expect(md).toContain("[기사 일부 누락]");
    expect(md).toContain("_(발췌)_");
    expect(md).toContain("| 익명 관계자 증언 |");
    expect(md).toContain("외부 사실 검증은 하지 않았습니다");
    expect(md).toContain("**Q.** chafe at");
  });
  test("한국어·영어가 UTF-8 왕복에서 깨지지 않는다", () => {
    expect(new TextDecoder().decode(new TextEncoder().encode(md))).toBe(md);
    expect(md).not.toContain("\uFFFD");
  });
  test("표 안의 | 는 이스케이프한다", () => {
    const a = structuredClone(analysis);
    a.vocabulary[0].meaning = "A | B";
    expect(analysisToMarkdown(a)).toContain("A \\| B");
  });
  test("사진·중제목이 없으면 없다고 표시한다", () => {
    const a = { ...analysis, photos: [], subheadings: [] };
    const out = analysisToMarkdown(a);
    expect(out).toContain("중제목 없음");
    expect(out).toContain("사진 없음");
  });
});

describe("단어장", () => {
  const words = wordsFromAnalysis("a1", analysis, "2026-12-17T00:00:00.000Z");
  test("단어와 구동사를 중복 없이 만든다", () => {
    expect(words.map((w) => w.word)).toEqual(["chafe", "dwindle", "commissioner", "idle", "chafe at", "at the expense of", "take up"]);
    expect(words.filter((w) => w.kind === "phrase")).toHaveLength(3);
  });
  test("CSV 는 BOM, 따옴표 이스케이프, 수식 주입 방지를 적용한다", () => {
    const tricky: WordRecord = { ...words[0], word: '=SUM(1)', meaning: '그는 "예"라고 했다, 정말', context: "줄\n바꿈" };
    const csv = wordsToCsv([tricky], () => "기사 제목");
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv).toContain(`"'=SUM(1)"`);
    expect(csv).toContain('"그는 ""예""라고 했다, 정말"');
    expect(csv.split("\r\n")[0]).toContain('"표현","구분","품사","뜻"');
  });
});

test("추가 질문 문맥에는 원문과 학습 자료가 들어간다", () => {
  const c = askContext(analysis);
  expect(c).toContain("# 인식된 원문\nPort city chafes at");
  expect(c).toContain('"keyMessage"');
});

test("파일 이름에서 쓸 수 없는 문자를 뺀다", () => {
  expect(safeFilename('A/B: "C"?')).toBe("A B C");
  expect(safeFilename("///")).toBe("article");
});
