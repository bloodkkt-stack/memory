import { CLAIM_LABEL, COMPLETENESS_LABEL, type Analysis, type ArticleRecord, type Expression, type WordRecord } from "./schema";

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s*\n\s*/g, " ").trim();
const quote = (s: string) => s.trim().split("\n").map((l) => `> ${l}`).join("\n");

function exprList(list: Expression[]): string[] {
  return list.map((e) => `- \`${e.expression}\`: ${e.meaning}${e.note ? ` — ${e.note}` : ""}`);
}

function table(head: string[], rows: string[][]): string[] {
  return [
    `| ${head.map(cell).join(" | ")} |`,
    `| ${head.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${head.map((_, i) => cell(r[i] ?? "")).join(" | ")} |`),
  ];
}

/** 저장된 분석 데이터로 Markdown 문서를 만든다(전체 복사·내보내기 공용). */
export function analysisToMarkdown(a: Analysis, meta?: Pick<ArticleRecord, "createdAt" | "qa" | "memo">): string {
  const L: string[] = [];
  const push = (...lines: string[]) => L.push(...lines);
  const h = (t: string) => push("", `## ${t}`, "");

  push(`# ${a.headline.original || "(제목 없음)"}`, "", `**${a.headline.translation}**`, "");
  const src = [
    a.source.publication && `신문: ${a.source.publication}`,
    a.source.publicationDate && `발행일: ${a.source.publicationDate}`,
    a.source.author && `기자: ${a.source.author}`,
    `분류: ${a.category}`,
    `원문 범위: ${COMPLETENESS_LABEL[a.source.completeness]}`,
    meta?.createdAt && `학습일: ${meta.createdAt.slice(0, 10)}`,
  ].filter(Boolean);
  push(src.join(" · "), "", "_외부 사실 검증은 하지 않았습니다. 해설과 배경지식은 AI 가 작성했습니다._");

  if (a.warnings.length) {
    h("⚠️ 확인 필요");
    push(...a.warnings.map((w) => `- ${w}`));
  }

  h("1. 대제목");
  push(`**${a.headline.original}**`, "", a.headline.translation, "", ...exprList(a.headline.expressions));
  if (a.headline.explanation) push("", a.headline.explanation);

  h("2. 중제목");
  if (a.subheadings.length === 0) push("중제목 없음");
  for (const s of a.subheadings) {
    push(`**${s.original}**`, "", s.translation, "", ...exprList(s.expressions));
    if (s.explanation) push("", s.explanation);
    push("");
  }

  h("3. 사진 설명 및 주요 관점");
  if (a.photos.length === 0) push("사진 없음");
  a.photos.forEach((p, i) => {
    if (a.photos.length > 1) push(`### 사진 ${i + 1}`, "");
    if (p.captionOriginal) push(`**${p.captionOriginal}**`, "", p.captionTranslation ?? "", "");
    else push("캡션 없음", "");
    push(...exprList(p.expressions));
    if (p.observations) push("", `- 관찰되는 장면: ${p.observations}`);
    if (p.interpretation) push(`- 해석(AI): ${p.interpretation}`);
    push("");
  });

  h("4. 기사 주요 내용 및 문장별 해설");
  a.sections.forEach((s, i) => {
    push(`### ${i + 1}) ${s.heading}`, "", quote(`**${s.original}**${s.isExcerpt ? " _(발췌)_" : ""}`), "", s.translation, "", ...exprList(s.expressions));
    if (s.grammar) push("", `**문법** ${s.grammar}`);
    if (s.explanation) push("", `**해설** ${s.explanation}`);
    push("");
  });

  h("5. 핵심 쟁점 및 배경지식");
  push(`- 누가: ${a.fiveW.who}`, `- 무엇을: ${a.fiveW.what}`, `- 왜: ${a.fiveW.why}`, `- 어떻게: ${a.fiveW.how}`, "");
  for (const k of a.keyIssues) {
    push(`### ${k.title}`, "", `- 기사 내용: ${k.articleSays}`);
    if (k.aiCommentary) push(`- AI 해설: ${k.aiCommentary}`);
    push("");
  }
  if (a.viewpoints.length) {
    push("### 입장별 논리", "", ...table(["입장", "논리", "근거"], a.viewpoints.map((v) => [v.side, v.argument, v.basis])), "");
  }
  if (a.claims.length) {
    push("### 사실과 주장 구분", "", ...table(["구분", "내용", "출처"], a.claims.map((c) => [CLAIM_LABEL[c.kind], c.statement, c.attribution])), "");
  }
  if (a.dataTable) push(`### ${a.dataTable.title}`, "", ...table(a.dataTable.columns, a.dataTable.rows), "");
  if (a.background.length) {
    push("### 배경지식 (AI 해설)", "", ...a.background.map((b) => `- **${b.term}** (${b.kind}): ${b.explanation}`));
  }

  h("6. 전체 기사 요약");
  push(a.summary, "", `**핵심 메시지:** ${a.keyMessage}`);

  h("7. 주요 단어");
  push(...table(["영어 단어", "품사", "한국어 뜻", "기사 속 문맥 또는 예문"], a.vocabulary.map((v) => [v.forms ? `${v.word} (${v.forms})` : v.word, v.partOfSpeech, v.meaning, v.context])));
  if (a.extraVocabulary.length) {
    push("", "### 추가 학습 (기사에 없는 관련 단어)", "", ...table(["영어 단어", "품사", "한국어 뜻", "비고"], a.extraVocabulary.map((v) => [v.word, v.partOfSpeech, v.meaning, v.note])));
  }

  h("8. 주요 구동사 및 숙어");
  push(...table(["영어 표현", "구분", "한국어 의미", "기사 속 의미"], a.phrases.map((p) => [p.expression, p.type, p.meaning, p.context])));

  h("9. 비즈니스 및 실생활 영어 활용 (AI 가 만든 예문)");
  for (const e of a.examples) push(`- \`${e.expression}\``, `  - ${e.english}`, `  - ${e.korean}`);

  if (meta?.memo) {
    h("메모");
    push(meta.memo);
  }
  if (meta?.qa.length) {
    h("추가 질문");
    for (const m of meta.qa) push(m.role === "user" ? `**Q.** ${m.content}` : m.content, "");
  }
  if (a.recognizedText) {
    h("인식된 원문");
    push(quote(a.recognizedText));
  }
  return L.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

const csvCell = (s: string) => {
  // 스프레드시트가 수식으로 해석하지 않도록 =,+,-,@ 로 시작하는 값 앞에 ' 를 붙인다.
  const v = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${v.replace(/"/g, '""')}"`;
};

/** Excel 에서 한글이 깨지지 않도록 UTF-8 BOM 을 붙인다. */
export function wordsToCsv(words: WordRecord[], titleOf: (articleId: string) => string): string {
  const head = ["표현", "구분", "품사", "뜻", "문맥", "기사", "즐겨찾기", "학습 완료", "저장일"];
  const rows = words.map((w) => [
    w.word,
    w.kind === "word" ? "단어" : "구동사·숙어",
    w.partOfSpeech,
    w.meaning,
    w.context,
    titleOf(w.articleId),
    w.favorite ? "Y" : "",
    w.learned ? "Y" : "",
    w.createdAt.slice(0, 10),
  ]);
  return "\uFEFF" + [head, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** 추가 질문에 쓰는 기사 문맥: 인식된 원문 + 핵심 학습 자료(원본 사진은 다시 보내지 않는다). */
export function askContext(a: Analysis): string {
  const { recognizedText, ...rest } = a;
  return `# 인식된 원문\n${recognizedText}\n\n# 학습 자료(JSON)\n${JSON.stringify(rest)}`;
}

export function safeFilename(s: string): string {
  return (s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "article");
}
